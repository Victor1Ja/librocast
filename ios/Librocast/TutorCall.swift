import AppIntents
import AVFoundation
import Combine
import ElevenLabs
import SwiftUI

/// A voice call with the librocast tutor (an ElevenLabs agent with Claude). The server picks
/// the questions and mints a one-call token; the agent saves each result on the server, which
/// schedules the next review. Online only — the offline quiz is the Repaso tab.
@MainActor
final class TutorCall: ObservableObject {
    enum Phase: Equatable { case idle, starting, live, ended(String?) }

    @Published private(set) var phase: Phase = .idle
    @Published private(set) var agentState: AgentState = .listening
    @Published private(set) var muted = false
    @Published private(set) var questions = 0
    @Published private(set) var startedAt: Date?

    private let client = ConversationClient()
    private var callId: String?
    private var conversationId: String?
    private var bag: Set<AnyCancellable> = []
    private weak var player: Player?
    private var credentials: Credentials?
    private var afterCall: (() async -> Void)?

    init() {
        client.$agentState.receive(on: RunLoop.main).sink { [weak self] in self?.agentState = $0 }.store(in: &bag)
        client.$state.receive(on: RunLoop.main).sink { [weak self] state in
            guard let self else { return }
            switch state {
            case let .connected(info):
                conversationId = info.conversationId
                phase = .live
                startedAt = startedAt ?? .now
            case .ended, .error:
                if phase == .live || phase == .starting { Task { await self.finish(nil) } }
            default:
                break
            }
        }.store(in: &bag)
        // The agent hangs up after saying goodbye, so the whole call needs no touch.
        client.callbacks.clientTools["end_call"] = { [weak self] _ in
            Task { @MainActor in await self?.hangUp() }
            return .result("ok")
        }
    }

    func start(credentials: Credentials, player: Player, sync: Sync, afterCall: @escaping () async -> Void) async {
        guard phase != .starting, phase != .live else { return }
        phase = .starting
        self.credentials = credentials
        self.player = player
        self.afterCall = afterCall
        if player.isPlaying { player.togglePlayPause() }
        // Ask for the microphone here first: the SDK's own request (v4.0.0) crashes the app when
        // the system prompt answers on a background queue; once granted, its check returns at once.
        guard await AVAudioApplication.requestRecordPermission() else {
            return await finish("Permite el micrófono en Ajustes → librocast para hablar con el tutor.")
        }
        // The server picks questions from what it knows was heard; send what this phone heard first.
        await sync.flush()

        guard let server = credentials.server else { return await finish("Sin servidor configurado.") }
        var request = URLRequest(url: server.appending(path: "api/app/tutor/start"))
        request.httpMethod = "POST"
        request.setValue(FeedClient.basicAuth(username: credentials.username, password: credentials.password), forHTTPHeaderField: "Authorization")
        struct Start: Decodable { let callId: String; let token: String; let questionCount: Int; let dynamicVariables: [String: String] }
        struct Failure: Decodable { let error: String }
        guard let (data, response) = try? await URLSession.shared.data(for: request) else {
            return await finish("Sin conexión. Sin internet usa el repaso de la pestaña Repaso.")
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200, let start = try? JSONDecoder().decode(Start.self, from: data) else {
            if status == 409 { return await finish("Aún no hay nada que repasar: termina un episodio que tenga preguntas.") }
            let detail = (try? JSONDecoder().decode(Failure.self, from: data))?.error
            return await finish("No se pudo empezar la llamada." + (detail.map { " (\($0))" } ?? ""))
        }
        callId = start.callId
        questions = start.questionCount
        // AirPods: a press hangs up, like a phone call, instead of resuming the episode.
        player.remoteOverride = { [weak self] in Task { await self?.hangUp() } }
        do {
            _ = try await client.startVoiceConversation(
                .conversationToken(start.token),
                config: ConversationConfig(dynamicVariables: start.dynamicVariables.mapValues { .string($0) })
            )
        } catch {
            await finish("No se pudo conectar: \(error.localizedDescription)")
        }
    }

    func toggleMute() async {
        try? await client.setMicMuted(!muted)
        muted = client.isMicMuted
    }

    func hangUp() async {
        guard phase == .live || phase == .starting else { return }
        await client.endConversation()
        await finish(nil)
    }

    /// Closes the call on the server (length, cost, summary) and pulls the new review dates.
    private func finish(_ message: String?) async {
        if case .ended = phase { return }
        let wasLive = phase == .live
        phase = .ended(message)
        player?.remoteOverride = nil
        if let callId, let credentials, let server = credentials.server {
            var request = URLRequest(url: server.appending(path: "api/app/tutor/end"))
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue(FeedClient.basicAuth(username: credentials.username, password: credentials.password), forHTTPHeaderField: "Authorization")
            request.httpBody = try? JSONSerialization.data(withJSONObject: ["callId": callId, "conversationId": conversationId as Any])
            _ = try? await URLSession.shared.data(for: request)
        }
        callId = nil
        conversationId = nil
        if wasLive { await afterCall?() }
    }

    func reset() {
        phase = .idle
        startedAt = nil
        questions = 0
    }
}

struct TutorCallView: View {
    @EnvironmentObject private var call: TutorCall
    @EnvironmentObject private var credentials: Credentials
    @EnvironmentObject private var player: Player
    @EnvironmentObject private var sync: Sync
    @EnvironmentObject private var likes: Likes
    @EnvironmentObject private var learning: Learning
    @Environment(\.dismiss) private var dismiss
    @State private var pulse = false

    var body: some View {
        VStack(spacing: 28) {
            Spacer()
            ZStack {
                Circle().fill(Color.librocast.opacity(0.18)).frame(width: 240, height: 240)
                    .scaleEffect(call.agentState == .speaking && pulse ? 1.12 : 1)
                Circle().fill(Color.librocast).frame(width: 150, height: 150)
                Image(systemName: icon).font(.system(size: 56, weight: .semibold)).foregroundStyle(.black)
            }
            .animation(.easeInOut(duration: 0.6).repeatForever(autoreverses: true), value: pulse)
            .onAppear { pulse = true }

            VStack(spacing: 6) {
                Text("Tutor de librocast").font(.title2.bold())
                Text(status).foregroundStyle(.secondary).multilineTextAlignment(.center)
                if let started = call.startedAt, call.phase == .live {
                    Text(started, style: .timer).font(.title3.monospacedDigit()).foregroundStyle(.secondary)
                }
            }
            Spacer()
            if call.phase == .live || call.phase == .starting {
                HStack(spacing: 60) {
                    Button { Task { await call.toggleMute() } } label: {
                        Image(systemName: call.muted ? "mic.slash.fill" : "mic.fill").font(.title)
                            .frame(width: 72, height: 72).background(Circle().fill(Color(white: 0.2)))
                    }
                    Button { Task { await call.hangUp() } } label: {
                        Image(systemName: "phone.down.fill").font(.title).foregroundStyle(.white)
                            .frame(width: 72, height: 72).background(Circle().fill(.red))
                    }
                }
                .buttonStyle(.plain)
                Text("Pulsa los AirPods para colgar").font(.caption).foregroundStyle(.secondary)
            } else {
                Button("Cerrar") { call.reset(); dismiss() }.buttonStyle(.borderedProminent)
            }
        }
        .padding(30)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(LinearGradient(colors: [Color(red: 0.3, green: 0.18, blue: 0.45), .black], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
        .onChange(of: call.phase) { _, phase in
            // A normal hang-up closes the screen by itself; an error stays up to be read.
            guard phase == .ended(nil) else { return }
            Task {
                try? await Task.sleep(for: .seconds(3))
                call.reset()
                dismiss()
            }
        }
        .task {
            if case .ended = call.phase { call.reset() }
            guard call.phase == .idle else { return }
            await call.start(credentials: credentials, player: player, sync: sync) {
                await sync.pull(into: likes, learning: learning)
            }
        }
    }

    private var icon: String {
        switch call.phase {
        case .ended: "phone.down.fill"
        default:
            switch call.agentState {
            case .speaking: "waveform"
            case .thinking: "ellipsis"
            default: "ear"
            }
        }
    }

    private var status: String {
        switch call.phase {
        case .idle, .starting: "Llamando…"
        case .live:
            switch call.agentState {
            case .speaking: "Hablando · \(call.questions) preguntas"
            case .thinking: "Pensando…"
            default: "Te escucho"
            }
        case let .ended(message): message ?? "Llamada terminada. Tus repasos se han actualizado."
        }
    }
}

// MARK: Hands-free start

extension Notification.Name {
    static let startTutorCall = Notification.Name("librocast.startTutorCall")
}

/// "Oye Siri, llama a mi tutor en librocast", or the Action Button: the call starts on its own.
struct TutorCallIntent: AppIntent {
    static let title: LocalizedStringResource = "Llamar al tutor de librocast"
    static let description = IntentDescription("Empieza una llamada de repaso por voz con el tutor.")
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        NotificationCenter.default.post(name: .startTutorCall, object: nil)
        return .result()
    }
}

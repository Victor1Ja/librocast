import SwiftUI

struct TranscriptLine: Decodable {
    let speaker: String
    let name: String
    let text: String
    let start: Double
    let end: Double
}

struct Transcript: Decodable {
    /// False when some times were spread by length instead of measured, so they may run a little early or late.
    let exact: Bool
    let lines: [TranscriptLine]

    /// The line being spoken, or the last one before a pause, so the highlight never goes blank mid-episode.
    func lineIndex(at seconds: Double) -> Int? {
        lines.lastIndex { $0.start <= seconds + 0.15 }
    }
}

/// Fetches an episode's transcript and keeps it on disk, so the lyrics also work offline.
enum TranscriptClient {
    enum Result {
        case ready(Transcript)
        /// The server is still building it from the episode's audio.
        case pending
        case unavailable
    }

    private static var folder: URL {
        let url = URL.applicationSupportDirectory.appending(path: "transcripts", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    static func cached(_ episodeID: String) -> Transcript? {
        guard let data = try? Data(contentsOf: folder.appending(path: "\(episodeID).json")) else { return nil }
        return try? JSONDecoder().decode(Transcript.self, from: data)
    }

    @MainActor
    static func fetch(_ episodeID: String, _ credentials: Credentials) async -> Result {
        if let transcript = cached(episodeID) { return .ready(transcript) }
        guard let server = credentials.server else { return .unavailable }
        var request = URLRequest(url: server.appending(path: "api/app/episodes/\(episodeID)/transcript"))
        request.setValue(FeedClient.basicAuth(username: credentials.username, password: credentials.password), forHTTPHeaderField: "Authorization")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              let status = (response as? HTTPURLResponse)?.statusCode else { return .unavailable }
        if status == 202 { return .pending }
        guard status == 200, let transcript = try? JSONDecoder().decode(Transcript.self, from: data) else { return .unavailable }
        try? data.write(to: folder.appending(path: "\(episodeID).json"))
        return .ready(transcript)
    }
}

/// The episode's words scrolling with the audio, like song lyrics: the current line lights up
/// and stays centred, and tapping a line jumps there.
struct LyricsView: View {
    @EnvironmentObject private var player: Player
    @EnvironmentObject private var credentials: Credentials
    @Environment(\.dismiss) private var dismiss
    @State private var state: TranscriptClient.Result?
    /// After the listener scrolls by hand, the view stops following the audio for a moment.
    @State private var manualUntil = Date.distantPast

    private var episodeID: String? { player.current?.episode.serverID }

    var body: some View {
        VStack(spacing: 0) {
            header
            content
            controls
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(player.tint.mix(with: .black, by: 0.25).ignoresSafeArea())
        .presentationBackground(.black)
        .task(id: episodeID) { await load() }
    }

    private var header: some View {
        HStack {
            Button { dismiss() } label: { Image(systemName: "chevron.down").font(.title3.weight(.semibold)) }
            Spacer()
            VStack(spacing: 2) {
                Text(player.current?.episode.title ?? "").font(.subheadline.weight(.bold)).lineLimit(1)
                Text(player.current?.showTitle ?? "").font(.caption).foregroundStyle(.white.opacity(0.7)).lineLimit(1)
            }
            Spacer()
            Image(systemName: "chevron.down").font(.title3).hidden()
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 22)
        .padding(.top, 20)
        .padding(.bottom, 8)
    }

    @ViewBuilder
    private var content: some View {
        switch state {
        case .ready(let transcript):
            lyrics(transcript)
        case .pending, nil:
            message("Preparando la transcripción…", spinner: true)
        case .unavailable:
            message(episodeID == nil ? "Este episodio no tiene transcripción." : "No se pudo cargar la transcripción.", spinner: false)
        }
    }

    private func lyrics(_ transcript: Transcript) -> some View {
        let current = transcript.lineIndex(at: player.elapsed)
        return ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 22) {
                    ForEach(transcript.lines.indices, id: \.self) { i in
                        let line = transcript.lines[i]
                        Button { player.seek(to: line.start) } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                if i == 0 || transcript.lines[i - 1].speaker != line.speaker {
                                    Text(line.name.uppercased())
                                        .font(.caption.weight(.heavy))
                                        .foregroundStyle(.white.opacity(i == current ? 0.9 : 0.45))
                                }
                                Text(line.text)
                                    .font(.title2.weight(.bold))
                                    .multilineTextAlignment(.leading)
                                    .foregroundStyle(color(i, current))
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .buttonStyle(.plain)
                        .id(i)
                    }
                    if !transcript.exact {
                        Text("Algunos tiempos son aproximados.")
                            .font(.footnote)
                            .foregroundStyle(.white.opacity(0.5))
                    }
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 140)
            }
            .scrollIndicators(.hidden)
            .simultaneousGesture(DragGesture().onChanged { _ in manualUntil = .now.addingTimeInterval(4) })
            .onChange(of: current) { _, index in
                guard let index, Date.now > manualUntil else { return }
                withAnimation(.easeInOut(duration: 0.45)) { proxy.scrollTo(index, anchor: .center) }
            }
            .onAppear { if let current { proxy.scrollTo(current, anchor: .center) } }
        }
    }

    /// Already said in white, the current line brightest, what is still to come dimmed.
    private func color(_ i: Int, _ current: Int?) -> Color {
        guard let current else { return .white.opacity(0.45) }
        if i == current { return .white }
        return i < current ? .white.opacity(0.7) : .black.opacity(0.55)
    }

    private func message(_ text: String, spinner: Bool) -> some View {
        VStack(spacing: 14) {
            Spacer()
            if spinner { ProgressView().tint(.white) }
            Text(text).font(.headline).foregroundStyle(.white.opacity(0.8)).multilineTextAlignment(.center)
            Spacer()
        }
        .padding(.horizontal, 32)
    }

    private var controls: some View {
        VStack(spacing: 6) {
            Slider(value: Binding(get: { player.elapsed }, set: { player.seek(to: $0) }), in: 0...max(player.duration, 1))
                .tint(.white)
            HStack {
                Text(minutes(player.elapsed))
                Spacer()
                Button { player.skip(-15) } label: { Image(systemName: "gobackward.15").font(.title3) }
                Spacer()
                Button { player.togglePlayPause() } label: {
                    Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                        .font(.title2)
                        .foregroundStyle(.black)
                        .frame(width: 52, height: 52)
                        .background(Circle().fill(.white))
                }
                Spacer()
                Button { player.skip(15) } label: { Image(systemName: "goforward.15").font(.title3) }
                Spacer()
                Text("-" + minutes(max(player.duration - player.elapsed, 0)))
            }
            .font(.caption.monospacedDigit())
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 12)
    }

    /// Asks again every few seconds while the server builds the transcript of an older episode.
    private func load() async {
        guard let id = episodeID else {
            state = .unavailable
            return
        }
        state = nil
        for _ in 0..<15 {
            let result = await TranscriptClient.fetch(id, credentials)
            state = result
            guard case .pending = result else { return }
            try? await Task.sleep(for: .seconds(6))
            if Task.isCancelled { return }
        }
        state = .unavailable
    }
}

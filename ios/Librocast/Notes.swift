import AVFoundation
import Foundation

/// A thought recorded while listening. The phone keeps the audio until it is uploaded; the
/// server transcribes it and the text comes back on the next sync.
struct VoiceNote: Codable, Identifiable {
    let id: String
    let recordedAt: Date
    let duration: Double
    let episodeServerID: String?
    let episodeTitle: String?
    let position: Double?
    var uploaded: Bool
    var transcript: String?
    var failed: Bool
    /// Saved by the tutor during a call: text only, kept on the server. Optional so notes stored
    /// by earlier versions still decode.
    var fromTutor: Bool?
}

@MainActor
final class Notes: ObservableObject {
    @Published private(set) var notes: [VoiceNote] = []
    @Published private(set) var recording = false
    @Published private(set) var elapsed: Double = 0

    private var recorder: AVAudioRecorder?
    private var timer: Timer?
    private var context: (episode: Episode?, title: String?, position: Double?) = (nil, nil, nil)

    private static let folder: URL = {
        let dir = URL.applicationSupportDirectory.appending(path: "Notes", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    init() {
        if let data = try? Data(contentsOf: Self.folder.appending(path: "notes.json")) {
            notes = (try? JSONDecoder().decode([VoiceNote].self, from: data)) ?? []
        }
    }

    func file(_ id: String) -> URL { Self.folder.appending(path: "\(id).m4a") }

    /// Starts recording, remembering the episode and moment it is about.
    func start(episode: Episode?, title: String?, position: Double?) async -> Bool {
        guard await AVAudioApplication.requestRecordPermission() else { return false }
        let session = AVAudioSession.sharedInstance()
        // Recording needs the microphone; the episode is paused meanwhile and playback resumes after.
        try? session.setCategory(.playAndRecord, mode: .spokenAudio, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try? session.setActive(true)
        let id = UUID().uuidString
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: 22_050,
            AVNumberOfChannelsKey: 1,
            AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
        ]
        guard let recorder = try? AVAudioRecorder(url: file(id), settings: settings), recorder.record() else { return false }
        self.recorder = recorder
        context = (episode, title, position)
        recording = true
        elapsed = 0
        timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.elapsed = self?.recorder?.currentTime ?? 0 }
        }
        return true
    }

    func stop() {
        guard let recorder else { return }
        let duration = recorder.currentTime
        recorder.stop()
        timer?.invalidate()
        recording = false
        let id = recorder.url.deletingPathExtension().lastPathComponent
        self.recorder = nil
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, policy: .longFormAudio)
        // Under a second is almost always an accidental tap.
        guard duration >= 1 else {
            try? FileManager.default.removeItem(at: file(id))
            return
        }
        notes.insert(VoiceNote(id: id, recordedAt: .now, duration: duration, episodeServerID: context.episode?.serverID,
                               episodeTitle: context.title, position: context.position, uploaded: false, transcript: nil, failed: false),
                     at: 0)
        save()
    }

    func delete(_ note: VoiceNote, credentials: Credentials) {
        try? FileManager.default.removeItem(at: file(note.id))
        notes.removeAll { $0.id == note.id }
        save()
        // A tutor note would come back on the next sync unless the server forgets it too.
        guard note.fromTutor == true, let server = credentials.server else { return }
        var components = URLComponents(url: server.appending(path: "api/app/notes"), resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "id", value: note.id)]
        var request = URLRequest(url: components.url!)
        request.httpMethod = "DELETE"
        request.setValue(FeedClient.basicAuth(username: credentials.username, password: credentials.password), forHTTPHeaderField: "Authorization")
        Task { _ = try? await URLSession.shared.data(for: request) }
    }

    /// Uploads what is waiting and picks up transcripts; called whenever the app syncs.
    func sync(_ credentials: Credentials) async {
        guard credentials.isComplete, let server = credentials.server else { return }
        let auth = FeedClient.basicAuth(username: credentials.username, password: credentials.password)
        for note in notes where !note.uploaded {
            guard let audio = try? Data(contentsOf: file(note.id)) else { continue }
            var request = URLRequest(url: server.appending(path: "api/app/notes"))
            request.httpMethod = "POST"
            request.setValue(auth, forHTTPHeaderField: "Authorization")
            let boundary = UUID().uuidString
            request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
            var fields = ["id": note.id, "duration": String(Int(note.duration)), "recordedAt": ISO8601DateFormatter().string(from: note.recordedAt)]
            if let e = note.episodeServerID { fields["episodeId"] = e }
            if let p = note.position { fields["position"] = String(Int(p)) }
            request.httpBody = Self.multipart(fields, file: audio, boundary: boundary)
            guard let (_, response) = try? await URLSession.shared.data(for: request),
                  [200, 201].contains((response as? HTTPURLResponse)?.statusCode ?? 0) else { return }
            update(note.id) { $0.uploaded = true }
        }
        var request = URLRequest(url: server.appending(path: "api/app/notes"))
        request.setValue(auth, forHTTPHeaderField: "Authorization")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        struct Remote: Decodable { let clientId: String; let status: String; let transcript: String?; let recordedAt: Date; let source: String? }
        struct Body: Decodable { let notes: [Remote] }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            return formatter.date(from: text) ?? ISO8601DateFormatter().date(from: text) ?? .now
        }
        guard let (data, _) = try? await URLSession.shared.data(for: request),
              let body = try? decoder.decode(Body.self, from: data) else { return }
        let tutorNotes = body.notes.filter { $0.source == "tutor" }
        // The server is the only copy of the tutor's notes: drop those deleted on the web.
        let tutorIDs = Set(tutorNotes.map(\.clientId))
        notes.removeAll { $0.fromTutor == true && !tutorIDs.contains($0.id) }
        for remote in body.notes {
            if remote.source == "tutor", !notes.contains(where: { $0.id == remote.clientId }) {
                notes.append(VoiceNote(id: remote.clientId, recordedAt: remote.recordedAt, duration: 0, episodeServerID: nil,
                                       episodeTitle: nil, position: nil, uploaded: true, transcript: remote.transcript,
                                       failed: false, fromTutor: true))
                continue
            }
            update(remote.clientId) {
                $0.transcript = remote.transcript
                $0.failed = remote.status == "failed"
            }
        }
        notes.sort { $0.recordedAt > $1.recordedAt }
        save()
    }

    private func update(_ id: String, _ change: (inout VoiceNote) -> Void) {
        guard let i = notes.firstIndex(where: { $0.id == id }) else { return }
        change(&notes[i])
        save()
    }

    private static func multipart(_ fields: [String: String], file: Data, boundary: String) -> Data {
        var body = Data()
        for (name, value) in fields {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n".utf8))
        }
        body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"note.m4a\"\r\nContent-Type: audio/mp4\r\n\r\n".utf8))
        body.append(file)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        return body
    }

    private func save() {
        try? JSONEncoder().encode(notes).write(to: Self.folder.appending(path: "notes.json"))
    }
}

import AVFoundation
import Foundation

// MARK: Offline pack (GET /api/app/pack)

struct Pack: Codable {
    struct Book: Codable { let id: String; let title: String; let chapters: [Chapter] }
    struct Chapter: Codable {
        let index: Int
        let title: String
        let episodeId: String
        let concepts: [Concept]
        let items: [QuizItem]
    }
    struct Concept: Codable { let id: String; let name: String; let summary: String }
    let generatedAt: String
    let books: [Book]
}

struct QuizItem: Codable, Identifiable {
    let id: String
    let conceptId: String
    let question: String
    let answer: String
    let rubric: String
    let difficulty: Int
    let questionAudioUrl: URL
    let answerAudioUrl: URL
}

/// A quiz item with where it comes from, for the review screen.
/// A learned concept and how well it is held, as the server computes it.
struct MasteryConcept: Codable, Identifiable {
    let id: String
    let name: String
    let summary: String
    let book: String
    let chapterIndex: Int
    let chapter: String
    let level: String
    let recall: Double?
    let lastNote: String?
}

/// A finished tutor call, as the server summarised it after reading the transcript.
struct PastCall: Codable, Identifiable {
    struct Topic: Codable, Hashable {
        let name: String
        let rating: Int
    }

    let id: String
    let startedAt: String
    let durationS: Int
    let summary: String?
    let pending: [String]
    let ideas: [String]
    let interests: [String]
    let topics: [Topic]

    var date: Date {
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return iso.date(from: startedAt) ?? ISO8601DateFormatter().date(from: startedAt) ?? .distantPast
    }
}

struct ReviewCard: Identifiable {
    let item: QuizItem
    let bookTitle: String
    let chapterTitle: String
    let concept: String
    var id: String { item.id }
}

// MARK: Spaced repetition (FSRS-5)

/// Free Spaced Repetition Scheduler, version 5, with its published default weights. It runs on
/// the phone because reviews happen offline; the server only keeps a copy of each result.
enum FSRS {
    static let w: [Double] = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
                              1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621]
    static let decay = -0.5
    static let factor = 19.0 / 81.0
    /// With 90% desired retention the next interval in days equals the stability.
    static let retention = 0.9

    enum Rating: Int, CaseIterable { case again = 1, hard, good, easy }

    struct State: Codable {
        var stability: Double
        var difficulty: Double
        var due: Date
        var lastReview: Date
        var reps: Int
        var lapses: Int
    }

    static func retrievability(elapsedDays t: Double, stability s: Double) -> Double {
        pow(1 + factor * t / s, decay)
    }

    static func interval(_ stability: Double) -> Double {
        let days = stability / factor * (pow(retention, 1 / decay) - 1)
        return min(36_500, max(1, days.rounded()))
    }

    private static func initialDifficulty(_ g: Rating) -> Double {
        clamp(w[4] - exp(w[5] * Double(g.rawValue - 1)) + 1)
    }

    private static func clamp(_ d: Double) -> Double { min(10, max(1, d)) }

    static func review(_ state: State?, _ g: Rating, now: Date = .now) -> State {
        guard let state else {
            let s = w[g.rawValue - 1]
            return State(stability: s, difficulty: initialDifficulty(g), due: due(now, s, g), lastReview: now,
                         reps: 1, lapses: g == .again ? 1 : 0)
        }
        let elapsed = max(0, now.timeIntervalSince(state.lastReview) / 86_400)
        let d = state.difficulty, s = state.stability
        // Difficulty moves toward the rating, damped near the ends, then reverts toward the default.
        let delta = -w[6] * Double(g.rawValue - 3)
        let next = d + delta * (10 - d) / 9
        let newD = clamp(w[7] * initialDifficulty(.easy) + (1 - w[7]) * next)

        let newS: Double
        if elapsed < 1 {
            // Same-day review: short-term stability update.
            newS = s * exp(w[17] * (Double(g.rawValue) - 3 + w[18]))
        } else {
            let r = retrievability(elapsedDays: elapsed, stability: s)
            if g == .again {
                newS = min(s, w[11] * pow(d, -w[12]) * (pow(s + 1, w[13]) - 1) * exp(w[14] * (1 - r)))
            } else {
                let hard = g == .hard ? w[15] : 1
                let easy = g == .easy ? w[16] : 1
                newS = s * (exp(w[8]) * (11 - d) * pow(s, -w[9]) * (exp(w[10] * (1 - r)) - 1) * hard * easy + 1)
            }
        }
        return State(stability: max(0.01, newS), difficulty: newD, due: due(now, newS, g), lastReview: now,
                     reps: state.reps + 1, lapses: state.lapses + (g == .again ? 1 : 0))
    }

    /// "Again" comes back in ten minutes, within the same session; the rest wait whole days.
    private static func due(_ now: Date, _ stability: Double, _ g: Rating) -> Date {
        g == .again ? now.addingTimeInterval(600) : now.addingTimeInterval(interval(stability) * 86_400)
    }

    /// "10 min", "3 d", "2 m" — shown under each rating button.
    static func label(_ state: State?, _ g: Rating) -> String {
        let next = review(state, g)
        let seconds = next.due.timeIntervalSinceNow
        if seconds < 3_600 { return "\(max(1, Int(seconds / 60))) min" }
        let days = Int((seconds / 86_400).rounded())
        return days < 31 ? "\(days) d" : "\(Int((Double(days) / 30).rounded())) m"
    }
}

// MARK: Store

/// The quiz bank, review schedule and streak, kept on the phone so review works with no
/// connection. Pack and question audio are fetched while online.
@MainActor
final class Learning: ObservableObject {
    @Published private(set) var pack: Pack?
    @Published private(set) var states: [String: FSRS.State] = [:]
    @Published private(set) var reviewDays: Set<String> = []
    @Published private(set) var audioProgress: (done: Int, total: Int) = (0, 0)
    @Published private(set) var lastRefresh: Date?
    /// Every learned concept with its level; cached so the Repaso tab shows it offline.
    @Published private(set) var mastery: [MasteryConcept] = []
    @Published private(set) var calls: [PastCall] = []
    /// Sends each answer to the server; set by the app once signed in.
    var onReview: ((QuizItem, FSRS.Rating, FSRS.State) -> Void)?

    static let newPerDay = 10
    private static let folder: URL = {
        let dir = URL.applicationSupportDirectory.appending(path: "Learning", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: dir.appending(path: "audio"), withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var url = dir
        try? url.setResourceValues(values)
        return dir
    }()

    init() {
        if let data = try? Data(contentsOf: Self.folder.appending(path: "pack.json")) {
            pack = try? JSONDecoder().decode(Pack.self, from: data)
        }
        if let data = try? Data(contentsOf: Self.folder.appending(path: "states.json")) {
            states = (try? JSONDecoder().decode([String: FSRS.State].self, from: data)) ?? [:]
        }
        reviewDays = Set(UserDefaults.standard.stringArray(forKey: "learning.days") ?? [])
        if let data = try? Data(contentsOf: Self.folder.appending(path: "mastery.json")) {
            mastery = (try? JSONDecoder().decode([MasteryConcept].self, from: data)) ?? []
        }
        if let data = try? Data(contentsOf: Self.folder.appending(path: "calls.json")) {
            calls = (try? JSONDecoder().decode([PastCall].self, from: data)) ?? []
        }
        lastRefresh = UserDefaults.standard.object(forKey: "learning.refreshed") as? Date
    }

    // MARK: Cards

    private var allCards: [ReviewCard] {
        guard let pack else { return [] }
        return pack.books.flatMap { book in
            book.chapters.flatMap { chapter in
                chapter.items.map { item in
                    ReviewCard(item: item, bookTitle: book.title, chapterTitle: chapter.title,
                               concept: chapter.concepts.first { $0.id == item.conceptId }?.name ?? "")
                }
            }
        }
    }

    /// Questions of chapters you have finished hearing; a quiz before the episode only tests guessing.
    private var unlockedCards: [ReviewCard] {
        guard let pack else { return [] }
        let heard = Set(pack.books.flatMap(\.chapters)
            .filter { UserDefaults.standard.bool(forKey: "done:librocast-\($0.episodeId)") }
            .flatMap { $0.items.map(\.id) })
        return allCards.filter { heard.contains($0.id) }
    }

    /// Chapters whose questions are waiting for you to finish the episode.
    var lockedCount: Int { totalQuestions - unlockedCards.count }

    var dueCards: [ReviewCard] {
        let now = Date.now
        return unlockedCards.filter { states[$0.id].map { $0.due <= now } ?? false }
            .sorted { (states[$0.id]?.due ?? .distantPast) < (states[$1.id]?.due ?? .distantPast) }
    }

    var newCards: [ReviewCard] {
        let introducedToday = states.values.filter { $0.reps == 1 && Calendar.current.isDateInToday($0.lastReview) }.count
        let left = max(0, Self.newPerDay - introducedToday)
        return Array(unlockedCards.filter { states[$0.id] == nil }.prefix(left))
    }

    /// Due reviews first, then a few new questions; kept short so a session fits dead time.
    func session(limit: Int = 20) -> [ReviewCard] {
        Array((dueCards + newCards).prefix(limit))
    }

    var totalQuestions: Int { allCards.count }
    var learningCount: Int { states.count }

    func state(_ id: String) -> FSRS.State? { states[id] }

    func answer(_ card: ReviewCard, _ rating: FSRS.Rating) {
        let next = FSRS.review(states[card.id], rating)
        states[card.id] = next
        reviewDays.insert(Self.day(.now))
        save()
        onReview?(card.item, rating, next)
    }

    /// A schedule from the server (another device or a reinstall) fills in what this phone lacks.
    func adopt(_ remote: [(id: String, state: FSRS.State)]) {
        var changed = false
        for (id, state) in remote where (states[id]?.lastReview ?? .distantPast) < state.lastReview {
            states[id] = state
            changed = true
        }
        if changed { save() }
    }

    // MARK: Streak

    nonisolated static func day(_ date: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// Consecutive days with a review or a finished episode. One missed day a week is forgiven
    /// (a "freeze"), so a single busy day does not wipe out weeks of habit.
    var streak: (days: Int, freezeUsed: Bool) {
        let active = reviewDays.union(Set(UserDefaults.standard.stringArray(forKey: "listen.days") ?? []))
        let isActive = { (offset: Int) in
            active.contains(Self.day(Calendar.current.date(byAdding: .day, value: -offset, to: .now)!))
        }
        // Today not done yet does not break the streak.
        var offset = isActive(0) ? 0 : 1
        var days = 0
        var lastFreeze: Int?
        while offset < 400 {
            if isActive(offset) {
                days += 1
            } else if days > 0, isActive(offset + 1), lastFreeze.map({ offset - $0 >= 7 }) ?? true {
                // A single missed day between active days is bridged, at most once a week.
                lastFreeze = offset
            } else {
                break
            }
            offset += 1
        }
        return (days, lastFreeze.map { $0 < 7 } ?? false)
    }

    // MARK: Download

    func refresh(_ credentials: Credentials) async {
        guard let server = credentials.server else { return }
        var request = URLRequest(url: server.appending(path: "api/app/pack"))
        request.setValue(FeedClient.basicAuth(username: credentials.username, password: credentials.password), forHTTPHeaderField: "Authorization")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let fresh = try? JSONDecoder().decode(Pack.self, from: data) else { return }
        pack = fresh
        try? data.write(to: Self.folder.appending(path: "pack.json"))
        lastRefresh = .now
        UserDefaults.standard.set(lastRefresh, forKey: "learning.refreshed")
        await refreshMastery(credentials)
        await downloadAudio()
    }

    func refreshMastery(_ credentials: Credentials) async {
        guard let server = credentials.server else { return }
        var request = URLRequest(url: server.appending(path: "api/app/mastery"))
        request.setValue(FeedClient.basicAuth(username: credentials.username, password: credentials.password), forHTTPHeaderField: "Authorization")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        struct Body: Decodable { let concepts: [MasteryConcept] }
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let body = try? JSONDecoder().decode(Body.self, from: data) else { return }
        mastery = body.concepts
        try? JSONEncoder().encode(body.concepts).write(to: Self.folder.appending(path: "mastery.json"))
        await refreshCalls(credentials)
    }

    /// Kept on the phone too, so the summaries can be read offline.
    func refreshCalls(_ credentials: Credentials) async {
        guard let server = credentials.server else { return }
        var request = URLRequest(url: server.appending(path: "api/app/tutor/calls"))
        request.setValue(FeedClient.basicAuth(username: credentials.username, password: credentials.password), forHTTPHeaderField: "Authorization")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        struct Body: Decodable { let calls: [PastCall] }
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let body = try? JSONDecoder().decode(Body.self, from: data) else { return }
        calls = body.calls
        try? JSONEncoder().encode(body.calls).write(to: Self.folder.appending(path: "calls.json"))
    }

    /// Every question and answer audio, so review works offline.
    func downloadAudio() async {
        let wanted = allCards.flatMap { [($0.item.questionAudioUrl, audioFile($0.id, "q")), ($0.item.answerAudioUrl, audioFile($0.id, "a"))] }
        let missing = wanted.filter { !FileManager.default.fileExists(atPath: $0.1.path()) }
        audioProgress = (wanted.count - missing.count, wanted.count)
        for (url, file) in missing {
            if let (tmp, response) = try? await URLSession.shared.download(from: url),
               (response as? HTTPURLResponse)?.statusCode == 200 {
                try? FileManager.default.removeItem(at: file)
                try? FileManager.default.moveItem(at: tmp, to: file)
            }
            audioProgress.done += 1
        }
    }

    func audioFile(_ id: String, _ side: String) -> URL {
        Self.folder.appending(path: "audio/\(id)-\(side).mp3")
    }

    func localAudio(_ card: ReviewCard, _ side: String) -> URL {
        let file = audioFile(card.id, side)
        if FileManager.default.fileExists(atPath: file.path()) { return file }
        return side == "q" ? card.item.questionAudioUrl : card.item.answerAudioUrl
    }

    private func save() {
        try? JSONEncoder().encode(states).write(to: Self.folder.appending(path: "states.json"))
        UserDefaults.standard.set(Array(reviewDays), forKey: "learning.days")
    }
}

/// Plays question and answer audio without touching the episode queue.
@MainActor
final class QuizAudio: ObservableObject {
    @Published private(set) var playing = false
    private var player: AVPlayer?
    private var observer: NSObjectProtocol?

    func play(_ url: URL) {
        player?.pause()
        let item = AVPlayerItem(url: url)
        player = AVPlayer(playerItem: item)
        if let observer { NotificationCenter.default.removeObserver(observer) }
        observer = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.playing = false }
        }
        player?.play()
        playing = true
    }

    func stop() {
        player?.pause()
        playing = false
    }
}

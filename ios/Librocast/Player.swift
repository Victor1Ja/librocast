import AVFoundation
import MediaPlayer
import SwiftUI

/// Plays a list of episodes in order and keeps going on its own with the screen locked.
/// Lock screen shows ±15 s; AirPods double/triple press send next/previous episode.
final class Player: ObservableObject {
    @Published private(set) var queue: [Track] = []
    @Published private(set) var index: Int?
    @Published private(set) var isPlaying = false
    @Published private(set) var elapsed: Double = 0
    @Published private(set) var duration: Double = 0

    var current: Track? { index.map { queue[$0] } }
    var tint: Color { current?.tint ?? Color(white: 0.3) }

    private let player = AVQueuePlayer()
    private var timeObserver: Any?
    private var itemObserver: NSKeyValueObservation?
    private var rateObserver: NSKeyValueObservation?
    private var queuedIDs: [ObjectIdentifier: Int] = [:]

    /// Listening events for the server: kind ("started", "progress", "paused", "completed") and position.
    var onEvent: ((Episode, String, Double) -> Void)?
    /// Called when the last episode of the queue ends, so autoplay can carry on with a suggestion.
    var onQueueEnd: (() -> Void)?
    /// A downloaded copy, when there is one, so episodes play offline.
    var localFile: ((Episode) -> URL?)?
    /// While a tutor call is on, the headphone button belongs to the call (it hangs up).
    var remoteOverride: (() -> Void)?

    init() {
        configureSession()
        configureRemoteCommands()
        // Twice a second, so the transcript's highlight follows the voices closely.
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] time in
            self?.tick(time)
        }
        itemObserver = player.observe(\.currentItem, options: [.new]) { [weak self] player, _ in
            DispatchQueue.main.async { self?.itemChanged(player.currentItem) }
        }
        rateObserver = player.observe(\.timeControlStatus, options: [.new]) { [weak self] player, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                let playing = player.timeControlStatus != .paused
                if playing != self.isPlaying, let track = self.current {
                    self.onEvent?(track.episode, playing ? "started" : "paused", self.elapsed)
                }
                self.isPlaying = playing
                self.updateNowPlaying()
            }
        }
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(finished(_:)), name: AVPlayerItem.didPlayToEndTimeNotification, object: nil)
    }

    // MARK: Queue

    /// Plays from `start` and keeps going through the rest of the list, even across books.
    func play(_ tracks: [Track], from start: Int) {
        queue = tracks
        enqueue(from: start)
        player.play()
    }

    func togglePlayPause() {
        if player.timeControlStatus == .paused { player.play() } else { player.pause() }
    }

    func next() {
        guard let i = index, i + 1 < queue.count else { return }
        player.advanceToNextItem()
    }

    func previous() {
        guard let i = index else { return }
        // Like music players: early in the episode go back one, otherwise restart it.
        if elapsed < 5, i > 0 {
            enqueue(from: i - 1)
            player.play()
        } else {
            seek(to: 0)
        }
    }

    func skip(_ seconds: Double) {
        seek(to: max(0, min(duration, elapsed + seconds)))
    }

    func seek(to seconds: Double) {
        player.seek(to: CMTime(seconds: seconds, preferredTimescale: 600)) { [weak self] _ in
            self?.elapsed = seconds
            self?.updateNowPlaying()
        }
    }

    private func enqueue(from start: Int) {
        player.removeAllItems()
        queuedIDs = [:]
        for i in start..<queue.count {
            let episode = queue[i].episode
            let item = AVPlayerItem(url: localFile?(episode) ?? episode.audioURL)
            queuedIDs[ObjectIdentifier(item)] = i
            player.insert(item, after: nil)
        }
        let saved = Progress.position(for: queue[start].episode.id)
        if saved > 5 { player.seek(to: CMTime(seconds: saved, preferredTimescale: 600)) }
    }

    private func itemChanged(_ item: AVPlayerItem?) {
        if let i = index, elapsed > 5 { Progress.save(elapsed, for: queue[i].episode.id) }
        index = item.flatMap { queuedIDs[ObjectIdentifier($0)] }
        elapsed = 0
        duration = current?.episode.durationSeconds ?? 0
        updateNowPlaying()
    }

    private func tick(_ time: CMTime) {
        guard let item = player.currentItem, let i = index else { return }
        elapsed = time.seconds
        let d = item.duration.seconds
        if d.isFinite, d > 0 { duration = d }
        // The first tick fires at 0:00 before the resume seek lands; saving it would lose the bookmark.
        if elapsed > 5, Int(elapsed) % 10 == 0 { Progress.save(elapsed, for: queue[i].episode.id) }
        if elapsed > 5, Int(elapsed) % 15 == 0, Int(elapsed) != lastReported {
            lastReported = Int(elapsed)
            onEvent?(queue[i].episode, "progress", elapsed)
        }
    }

    private var lastReported = -1

    /// Appends tracks without interrupting what is playing (autoplay of suggestions).
    func append(_ tracks: [Track]) {
        let wasIdle = player.currentItem == nil
        for track in tracks where !queue.contains(where: { $0.id == track.id }) {
            queue.append(track)
            let item = AVPlayerItem(url: localFile?(track.episode) ?? track.episode.audioURL)
            queuedIDs[ObjectIdentifier(item)] = queue.count - 1
            player.insert(item, after: nil)
        }
        if wasIdle { player.play() }
    }

    @objc private func finished(_ note: Notification) {
        guard let item = note.object as? AVPlayerItem, let i = queuedIDs[ObjectIdentifier(item)] else { return }
        DispatchQueue.main.async {
            let episode = self.queue[i].episode
            let end = episode.durationSeconds ?? self.duration
            Progress.save(end, for: episode.id)
            Progress.markCompleted(episode.id)
            self.onEvent?(episode, "completed", end)
            if i == self.queue.count - 1 { self.onQueueEnd?() }
        }
    }

    // MARK: System integration

    private func configureSession() {
        let session = AVAudioSession.sharedInstance()
        // Long-form spoken audio: the system treats it like a podcast (AirPods, route sharing).
        try? session.setCategory(.playback, mode: .spokenAudio, policy: .longFormAudio)
        try? session.setActive(true)
    }

    private func configureRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.addTarget { [weak self] _ in
            if let override = self?.remoteOverride { override(); return .success }
            self?.player.play(); return .success
        }
        center.pauseCommand.addTarget { [weak self] _ in
            if let override = self?.remoteOverride { override(); return .success }
            self?.player.pause(); return .success
        }
        center.togglePlayPauseCommand.addTarget { [weak self] _ in
            if let override = self?.remoteOverride { override(); return .success }
            self?.togglePlayPause(); return .success
        }
        center.nextTrackCommand.addTarget { [weak self] _ in self?.next(); return .success }
        center.previousTrackCommand.addTarget { [weak self] _ in self?.previous(); return .success }
        center.skipForwardCommand.preferredIntervals = [15]
        center.skipForwardCommand.addTarget { [weak self] _ in self?.skip(15); return .success }
        center.skipBackwardCommand.preferredIntervals = [15]
        center.skipBackwardCommand.addTarget { [weak self] _ in self?.skip(-15); return .success }
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            self?.seek(to: e.positionTime)
            return .success
        }
    }

    @objc private func interrupted(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              AVAudioSession.InterruptionType(rawValue: raw) == .ended,
              let optionsRaw = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt,
              AVAudioSession.InterruptionOptions(rawValue: optionsRaw).contains(.shouldResume) else { return }
        player.play()
    }

    private func updateNowPlaying() {
        guard let track = current else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: track.episode.title,
            MPMediaItemPropertyAlbumTitle: track.showTitle,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: elapsed,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
        ]
        if duration > 0 { info[MPMediaItemPropertyPlaybackDuration] = duration }
        if let img = track.cover { info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: img.size) { _ in img } }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }
}

/// Where each episode was left, so it resumes there.
enum Progress {
    static func position(for id: String) -> Double {
        UserDefaults.standard.double(forKey: "pos:\(id)")
    }

    static func save(_ seconds: Double, for id: String) {
        UserDefaults.standard.set(seconds, forKey: "pos:\(id)")
        UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: "at:\(id)")
    }

    /// When the episode was last played, so "Seguir escuchando" puts the latest first.
    static func lastPlayed(_ id: String) -> Double {
        UserDefaults.standard.double(forKey: "at:\(id)")
    }

    static func fraction(_ episode: Episode) -> Double {
        guard let d = episode.durationSeconds, d > 0 else { return 0 }
        return min(position(for: episode.id) / d, 1)
    }

    /// The last seconds are the outro music, so near the end counts as heard; so does the server saying so.
    static func isFinished(_ episode: Episode) -> Bool {
        if UserDefaults.standard.bool(forKey: "done:\(episode.id)") { return true }
        guard let d = episode.durationSeconds, d > 0 else { return false }
        return position(for: episode.id) >= d - 15
    }

    static func markCompleted(_ id: String, _ done: Bool = true) {
        UserDefaults.standard.set(done, forKey: "done:\(id)")
        guard done else { return }
        // Finishing an episode keeps the learning streak alive too.
        var days = Set(UserDefaults.standard.stringArray(forKey: "listen.days") ?? [])
        days.insert(Learning.day(.now))
        UserDefaults.standard.set(Array(days), forKey: "listen.days")
    }

    /// A bookmark from the server; kept only when it is newer than the one on this phone.
    static func merge(position: Double, completed: Bool, updatedAt: Date, for id: String) {
        if updatedAt.timeIntervalSince1970 > lastPlayed(id) {
            UserDefaults.standard.set(position, forKey: "pos:\(id)")
            UserDefaults.standard.set(updatedAt.timeIntervalSince1970, forKey: "at:\(id)")
        }
        if completed { markCompleted(id) }
    }
}

/// An episode plus the book it belongs to, so a queue can mix books (the liked list does).
struct Track: Identifiable {
    let episode: Episode
    let showTitle: String
    let cover: UIImage?
    let tint: Color

    var id: String { episode.id }
}

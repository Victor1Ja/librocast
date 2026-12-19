import SwiftUI

extension Color {
    /// librocast's own accent: warm amber, so the app has its own identity.
    static let librocast = Color(red: 0.98, green: 0.62, blue: 0.22)
}

enum Route: Hashable {
    case book(String)
    case liked
    case notes
}

struct ContentView: View {
    @EnvironmentObject private var credentials: Credentials
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var player: Player
    @EnvironmentObject private var likes: Likes
    @EnvironmentObject private var sync: Sync
    @EnvironmentObject private var downloads: Downloads
    @EnvironmentObject private var learning: Learning
    @EnvironmentObject private var notes: Notes
    @Environment(\.scenePhase) private var scenePhase
    @State private var recording = false
    @State private var calling = false

    var body: some View {
        Group {
            if credentials.isComplete {
                TabView {
                    Tab("Inicio", systemImage: "house.fill") { NavigationStack { HomeView().withRoutes() } }
                    Tab("Repaso", systemImage: "brain.head.profile") { NavigationStack { ReviewHome().withRoutes() } }
                    Tab("Me gusta", systemImage: "heart.fill") { NavigationStack { LikedView().withRoutes() } }
                }
                .task(id: credentials.username) {
                    connectSync()
                    await sync.pull(into: likes, learning: learning)
                    await library.load(credentials)
                    await learning.refresh(credentials)
                    await notes.sync(credentials)
                }
                .onChange(of: scenePhase) { _, phase in
                    // Coming back pulls what another device did; leaving sends what this one did.
                    if phase == .active {
                        Task {
                            await sync.pull(into: likes, learning: learning)
                            await notes.sync(credentials)
                        }
                    }
                    if phase == .background { Task { await sync.flush() } }
                }
                .onReceive(NotificationCenter.default.publisher(for: .recordNote)) { _ in recording = true }
                .sheet(isPresented: $recording) { RecorderSheet() }
                .onReceive(NotificationCenter.default.publisher(for: .startTutorCall)) { _ in calling = true }
                .fullScreenCover(isPresented: $calling) { TutorCallView() }
            } else {
                SignInView()
            }
        }
        .background(Color.black)
    }

    private func connectSync() {
        sync.credentials = credentials
        player.onEvent = { [weak sync] episode, kind, position in
            sync?.record(episode, kind: kind, position: position)
            // Optional: the tutor calls as soon as an episode ends, so review needs no touch at all.
            if kind == "completed", UserDefaults.standard.bool(forKey: "tutorAfterEpisode") {
                NotificationCenter.default.post(name: .startTutorCall, object: nil)
            }
        }
        likes.onChange = { [weak sync] id, liked in sync?.like(id, liked) }
        sync.adoptLocalLikes(likes.ids)
        player.localFile = { [weak downloads] episode in downloads?.localURL(episode) }
        downloads.onSaved = { [weak sync] episode in sync?.record(episode, kind: "downloaded", position: 0) }
        learning.onReview = { [weak sync] item, rating, state in sync?.review(item, rating, state) }
        player.onQueueEnd = { [weak library, weak player, credentials] in
            guard Autoplay.enabled else { return }
            Task { @MainActor in
                await library?.loadSuggestions(credentials)
                guard let library, let player else { return }
                // Carries on with the best-scored book not just played, through the rest of that book.
                let played = Set(player.queue.map(\.id))
                guard let next = library.suggestions.first(where: { !played.contains($0.id) }),
                      let rest = library.continuation(from: next) else { return }
                player.append(Array(rest.tracks[rest.start...]))
            }
        }
    }
}

private extension View {
    func withRoutes() -> some View {
        modifier(Routes())
    }
}

/// Book and liked pages, the mini player and the dark wash shared by every tab.
private struct Routes: ViewModifier {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var player: Player

    func body(content: Content) -> some View {
        content
            .navigationDestination(for: Route.self) { route in
                Group {
                    switch route {
                    case .book(let id):
                        if let show = library.show(id: id) { BookView(show: show) }
                    case .liked:
                        LikedView()
                    case .notes:
                        NotesView()
                    }
                }
                // Pushed pages need the mini player too; the root's inset does not reach them.
                .safeAreaInset(edge: .bottom) { if player.current != nil { MiniPlayer() } }
            }
            .toolbarBackground(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) { if player.current != nil { MiniPlayer() } }
    }
}

// MARK: Sign in

struct SignInView: View {
    @EnvironmentObject private var credentials: Credentials
    @State private var account = ""
    @State private var accountPassword = ""
    @State private var error: String?
    @State private var working = false
    @State private var editingServer = Credentials.bundledServer.isEmpty

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Image(systemName: "headphones").font(.system(size: 44)).foregroundStyle(Color.librocast)
                Text("librocast").font(.largeTitle.bold())
                Text("Inicia sesión con tu cuenta para escuchar todos tus libros.")
                    .foregroundStyle(.secondary)

                VStack(spacing: 12) {
                    field { TextField("Usuario", text: $account).textContentType(.username) }
                    field { SecureField("Contraseña", text: $accountPassword).textContentType(.password) }
                    if editingServer {
                        field {
                            TextField("https://tu-servidor", text: $credentials.serverURL)
                                .keyboardType(.URL)
                        }
                    }
                }
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()

                if let error { Text(error).font(.footnote).foregroundStyle(.red) }

                Button {
                    Task { await signIn() }
                } label: {
                    Group {
                        if working { ProgressView().tint(.black) } else { Text("Iniciar sesión").bold() }
                    }
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .foregroundStyle(.black)
                    .background(Capsule().fill(Color.librocast))
                }
                .buttonStyle(.plain)
                .disabled(working || account.isEmpty || accountPassword.isEmpty)

                if !editingServer {
                    Button("Servidor: \(credentials.server?.host() ?? "—")") { editingServer = true }
                        .font(.footnote).foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                }
            }
            .padding(28)
            .padding(.top, 60)
        }
        .background(LinearGradient(colors: [Color.librocast.opacity(0.35), .black], startPoint: .top, endPoint: .center).ignoresSafeArea())
    }

    private func field<F: View>(@ViewBuilder _ content: () -> F) -> some View {
        content()
            .padding(.horizontal, 16)
            .frame(height: 50)
            .background(RoundedRectangle(cornerRadius: 10).fill(Color(white: 0.14)))
    }

    private func signIn() async {
        working = true
        defer { working = false }
        do {
            try await credentials.signIn(account: account, accountPassword: accountPassword)
            accountPassword = ""
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

// MARK: Home

struct HomeView: View {
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var likes: Likes
    @EnvironmentObject private var player: Player
    @EnvironmentObject private var credentials: Credentials
    @State private var showingSettings = false

    private var greeting: String {
        switch Calendar.current.component(.hour, from: .now) {
        case 5..<12: "Buenos días"
        case 12..<20: "Buenas tardes"
        default: "Buenas noches"
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                Text(greeting).font(.title.bold())

                if let error = library.error, library.shows.isEmpty {
                    ContentUnavailableView("No se pudo cargar", systemImage: "exclamationmark.triangle", description: Text(error))
                } else if !library.loaded {
                    ProgressView().frame(maxWidth: .infinity)
                } else if library.shows.isEmpty {
                    ContentUnavailableView("Aún no hay episodios", systemImage: "books.vertical",
                                           description: Text("Sube un libro en la web y genera sus capítulos."))
                } else {
                    quickGrid
                    let started = library.inProgress
                    if !started.isEmpty {
                        section("Seguir escuchando") {
                            ForEach(started.prefix(10)) { track in
                                ContinueCard(track: track) { resume(track) }
                            }
                        }
                    }
                    let suggested = library.suggestions
                    if !suggested.isEmpty {
                        section("Para ti") {
                            ForEach(suggested.prefix(10)) { track in
                                ContinueCard(track: track) { resume(track) }
                            }
                        }
                    }
                    section("Tus libros") {
                        ForEach(library.shows) { show in
                            NavigationLink(value: Route.book(show.id)) { BookCard(show: show) }
                                .buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .background(alignment: .top) {
            LinearGradient(colors: [Color.librocast.opacity(0.25), .black], startPoint: .top, endPoint: .bottom)
                .frame(height: 320).ignoresSafeArea()
        }
        .background(Color.black)
        .refreshable { await library.load(credentials) }
        .toolbar {
            Button { showingSettings = true } label: { Image(systemName: "gearshape") }
        }
        .sheet(isPresented: $showingSettings) { SettingsView() }
    }

    /// Spotify-style shortcuts: liked episodes first, then the most recent books.
    private var quickGrid: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
            NavigationLink(value: Route.liked) {
                QuickTile(title: "Me gusta") { LikedArt(size: 56) }
            }
            NavigationLink(value: Route.notes) {
                QuickTile(title: "Notas") {
                    Image(systemName: "mic.fill").font(.title2).foregroundStyle(.white)
                        .frame(width: 56, height: 56).background(Color(red: 0.3, green: 0.18, blue: 0.45))
                }
            }
            ForEach(library.shows.prefix(5)) { show in
                NavigationLink(value: Route.book(show.id)) {
                    QuickTile(title: show.title) { Cover(image: library.covers[show.id], corner: 0).frame(width: 56) }
                }
            }
        }
        .buttonStyle(.plain)
    }

    private func section<C: View>(_ title: String, @ViewBuilder content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title2.bold())
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 14) { content() }
            }
            .scrollClipDisabled()
        }
    }

    /// Resumes inside its own book, so the queue carries on with that book's next chapters.
    private func resume(_ track: Track) {
        guard let show = library.shows.first(where: { $0.episodes.contains { $0.id == track.id } }),
              let i = show.episodes.firstIndex(where: { $0.id == track.id }) else { return }
        player.play(library.tracks(of: show), from: i)
    }
}

struct QuickTile<Art: View>: View {
    let title: String
    @ViewBuilder let art: () -> Art

    var body: some View {
        HStack(spacing: 10) {
            art()
            Text(title).font(.footnote.bold()).lineLimit(2).multilineTextAlignment(.leading)
            Spacer(minLength: 0)
        }
        .frame(height: 56)
        .background(Color(white: 0.16))
        .clipShape(.rect(cornerRadius: 6))
    }
}

struct ContinueCard: View {
    let track: Track
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                Cover(image: track.cover, corner: 6)
                    .frame(width: 150)
                    .overlay(alignment: .bottomTrailing) {
                        Image(systemName: "play.fill")
                            .font(.callout).foregroundStyle(.black)
                            .frame(width: 38, height: 38)
                            .background(Circle().fill(Color.librocast))
                            .padding(8)
                    }
                Capsule().fill(Color(white: 0.3)).frame(width: 150, height: 3)
                    .overlay(alignment: .leading) {
                        Capsule().fill(Color.librocast).frame(width: 150 * Progress.fraction(track.episode), height: 3)
                    }
                Text(track.episode.title).font(.footnote.bold()).lineLimit(2)
                Text(track.showTitle).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            .frame(width: 150, alignment: .leading)
        }
        .buttonStyle(.plain)
    }
}

struct BookCard: View {
    @EnvironmentObject private var library: Library
    let show: Show

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Cover(image: library.covers[show.id], corner: 6).frame(width: 150)
            Text(show.title).font(.footnote.bold()).lineLimit(2)
            Text(show.author ?? "\(show.episodes.count) episodios").font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
        .frame(width: 150, alignment: .leading)
    }
}

// MARK: Book

struct Cover: View {
    let image: UIImage?
    var corner: CGFloat = 6

    var body: some View {
        // Book covers are portrait; a square frame keeps every screen's layout stable.
        Color(white: 0.2)
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                if let image {
                    Image(uiImage: image).resizable().scaledToFill()
                } else {
                    Image(systemName: "book.closed.fill").foregroundStyle(.secondary)
                }
            }
            .clipShape(.rect(cornerRadius: corner))
    }
}

struct BookView: View {
    @EnvironmentObject private var player: Player
    @EnvironmentObject private var library: Library
    let show: Show

    private var totalMinutes: Int {
        Int(show.episodes.compactMap(\.durationSeconds).reduce(0, +) / 60)
    }

    /// Where "Play" starts: the first episode not yet finished, so the book picks up where you left it.
    private var resumeIndex: Int {
        show.episodes.firstIndex { !Progress.isFinished($0) } ?? 0
    }

    private var isThisShowCurrent: Bool {
        show.episodes.contains { $0.id == player.current?.id }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Cover(image: library.covers[show.id], corner: 4)
                    .frame(width: 230)
                    .shadow(color: .black.opacity(0.5), radius: 24, y: 12)
                    .frame(maxWidth: .infinity)
                VStack(alignment: .leading, spacing: 8) {
                    Text(show.title).font(.title.bold())
                    if let author = show.author { Text(author).font(.subheadline.weight(.semibold)) }
                    HStack {
                        Text("Audiolibro · \(show.episodes.count) episodios · \(totalMinutes) min")
                            .font(.caption).foregroundStyle(.secondary)
                        Spacer()
                        DownloadBookButton(episodes: show.episodes)
                        PlayButton(isPlaying: isThisShowCurrent && player.isPlaying) {
                            if isThisShowCurrent { player.togglePlayPause() } else { player.play(library.tracks(of: show), from: resumeIndex) }
                        }
                    }
                }
                LazyVStack(spacing: 0) {
                    ForEach(Array(show.episodes.enumerated()), id: \.element.id) { i, episode in
                        EpisodeRow(leading: .number(i + 1), track: library.track(episode, in: show), subtitle: nil)
                            .contentShape(.rect)
                            // Plays this one, then keeps going through the rest of the book.
                            .onTapGesture { player.play(library.tracks(of: show), from: i) }
                    }
                }
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 24)
        }
        .background(alignment: .top) {
            LinearGradient(colors: [library.tint(for: show), .black], startPoint: .top, endPoint: .bottom)
                .frame(height: 520).ignoresSafeArea()
        }
        .background(Color.black)
    }
}

struct PlayButton: View {
    let isPlaying: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: isPlaying ? "pause.fill" : "play.fill")
                .font(.title2).foregroundStyle(.black)
                .frame(width: 56, height: 56)
                .background(Circle().fill(Color.librocast))
        }
        .buttonStyle(.plain)
    }
}

// MARK: Liked

struct LikedArt: View {
    let size: CGFloat

    var body: some View {
        LinearGradient(colors: [Color.librocast, Color(red: 0.75, green: 0.2, blue: 0.25)], startPoint: .topLeading, endPoint: .bottomTrailing)
            .frame(width: size, height: size)
            .overlay(Image(systemName: "heart.fill").font(.system(size: size * 0.38)).foregroundStyle(.white))
    }
}

struct LikedView: View {
    @EnvironmentObject private var player: Player
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var likes: Likes

    var body: some View {
        let tracks = library.tracks(ids: likes.ids)
        let isCurrent = tracks.contains { $0.id == player.current?.id }
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                LikedArt(size: 200).clipShape(.rect(cornerRadius: 4))
                    .shadow(color: .black.opacity(0.5), radius: 24, y: 12)
                    .frame(maxWidth: .infinity)
                VStack(alignment: .leading, spacing: 8) {
                    Text("Me gusta").font(.title.bold())
                    HStack {
                        Text("\(tracks.count) episodios").font(.caption).foregroundStyle(.secondary)
                        Spacer()
                        if !tracks.isEmpty {
                            PlayButton(isPlaying: isCurrent && player.isPlaying) {
                                if isCurrent { player.togglePlayPause() } else { player.play(tracks, from: 0) }
                            }
                        }
                    }
                }
                if tracks.isEmpty {
                    ContentUnavailableView("Aún no te gusta nada", systemImage: "heart",
                                           description: Text("Toca el corazón en un episodio para guardarlo aquí."))
                } else {
                    LazyVStack(spacing: 0) {
                        ForEach(Array(tracks.enumerated()), id: \.element.id) { i, track in
                            EpisodeRow(leading: .cover, track: track, subtitle: track.showTitle)
                                .contentShape(.rect)
                                .onTapGesture { player.play(tracks, from: i) }
                        }
                    }
                }
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 24)
        }
        .background(alignment: .top) {
            LinearGradient(colors: [Color(red: 0.55, green: 0.25, blue: 0.15), .black], startPoint: .top, endPoint: .bottom)
                .frame(height: 520).ignoresSafeArea()
        }
        .background(Color.black)
    }
}

// MARK: Rows

struct EpisodeRow: View {
    enum Leading { case number(Int), cover }

    @EnvironmentObject private var player: Player
    @EnvironmentObject private var likes: Likes
    let leading: Leading
    let track: Track
    let subtitle: String?

    var body: some View {
        let episode = track.episode
        let isCurrent = player.current?.id == track.id
        let fraction = Progress.fraction(episode)
        let finished = Progress.isFinished(episode)
        HStack(spacing: 14) {
            switch leading {
            case .number(let n):
                Group {
                    if isCurrent {
                        Image(systemName: player.isPlaying ? "waveform" : "pause.fill")
                            .symbolEffect(.variableColor.iterative, isActive: player.isPlaying)
                    } else {
                        Text("\(n)").monospacedDigit()
                    }
                }
                .frame(width: 26)
                .foregroundStyle(isCurrent ? Color.librocast : .secondary)
            case .cover:
                Cover(image: track.cover, corner: 4).frame(width: 48)
            }

            VStack(alignment: .leading, spacing: 5) {
                Text(episode.title)
                    .font(.body.weight(.medium))
                    .foregroundStyle(isCurrent ? Color.librocast : .primary)
                    .lineLimit(2)
                HStack(spacing: 8) {
                    if finished { Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.librocast) }
                    if let subtitle { Text(subtitle).lineLimit(1) }
                    if let d = episode.durationSeconds { Text(minutes(d)) }
                    if fraction > 0, !finished {
                        Capsule().fill(Color(white: 0.3))
                            .frame(width: 48, height: 3)
                            .overlay(alignment: .leading) {
                                Capsule().fill(Color.librocast).frame(width: 48 * fraction, height: 3)
                            }
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            DownloadButton(episode: track.episode)
            LikeButton(id: track.id)
        }
        .padding(.vertical, 10)
    }
}

struct LikeButton: View {
    @EnvironmentObject private var likes: Likes
    let id: String

    var body: some View {
        let liked = likes.contains(id)
        Button { likes.toggle(id) } label: {
            Image(systemName: liked ? "heart.fill" : "heart")
                .font(.title3)
                .foregroundStyle(liked ? Color.librocast : .secondary)
                .contentTransition(.symbolEffect(.replace))
                .frame(width: 36, height: 36)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(liked ? "Quitar de Me gusta" : "Añadir a Me gusta")
    }
}

// MARK: Player

struct MiniPlayer: View {
    @EnvironmentObject private var player: Player
    @State private var expanded = false

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Cover(image: player.current?.cover, corner: 4).frame(width: 42)
                VStack(alignment: .leading, spacing: 2) {
                    Text(player.current?.episode.title ?? "").font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text(player.current?.showTitle ?? "").font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer(minLength: 8)
                if let id = player.current?.id { LikeButton(id: id) }
                Button { player.togglePlayPause() } label: {
                    Image(systemName: player.isPlaying ? "pause.fill" : "play.fill").font(.title2)
                }
                .frame(width: 36)
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            GeometryReader { geo in
                Capsule().fill(Color.white.opacity(0.25))
                    .overlay(alignment: .leading) {
                        Capsule().fill(Color.white)
                            .frame(width: geo.size.width * (player.duration > 0 ? player.elapsed / player.duration : 0))
                    }
            }
            .frame(height: 2)
            .padding(.horizontal, 10)
            .padding(.bottom, 2)
        }
        .background(RoundedRectangle(cornerRadius: 10).fill(player.tint.mix(with: .black, by: 0.45)))
        .padding(.horizontal, 8)
        .padding(.bottom, 4)
        .contentShape(.rect)
        .onTapGesture { expanded = true }
        .sheet(isPresented: $expanded) { NowPlayingView() }
    }
}

struct NowPlayingView: View {
    @EnvironmentObject private var player: Player
    @Environment(\.dismiss) private var dismiss
    @State private var recordingNote = false
    @State private var showingLyrics = false

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button { dismiss() } label: { Image(systemName: "chevron.down").font(.title3.weight(.semibold)) }
                Spacer()
                VStack(spacing: 2) {
                    Text("REPRODUCIENDO DE").font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
                    Text(player.current?.showTitle ?? "").font(.caption.weight(.bold)).lineLimit(1)
                }
                Spacer()
                Image(systemName: "chevron.down").font(.title3).hidden()
            }
            .buttonStyle(.plain)
            .padding(.top, 20)

            Spacer(minLength: 24)
            Cover(image: player.current?.cover, corner: 8)
                .shadow(color: .black.opacity(0.5), radius: 30, y: 16)
            Spacer(minLength: 24)

            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(player.current?.episode.title ?? "").font(.title3.bold()).lineLimit(2)
                    Text(player.current?.showTitle ?? "").foregroundStyle(.secondary)
                }
                Spacer()
                Button { showingLyrics = true } label: {
                    Image(systemName: "quote.bubble").font(.title2).foregroundStyle(.secondary).frame(width: 36, height: 36)
                }
                .buttonStyle(.plain)
                .disabled(player.current?.episode.serverID == nil)
                .accessibilityLabel("Ver transcripción")
                Button { recordingNote = true } label: {
                    Image(systemName: "mic.circle").font(.title2).foregroundStyle(.secondary).frame(width: 36, height: 36)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Grabar nota de voz")
                if let id = player.current?.id { LikeButton(id: id) }
            }

            VStack(spacing: 2) {
                Slider(value: Binding(get: { player.elapsed }, set: { player.seek(to: $0) }),
                       in: 0...max(player.duration, 1))
                    .tint(.white)
                HStack {
                    Text(minutes(player.elapsed))
                    Spacer()
                    Text("-" + minutes(max(player.duration - player.elapsed, 0)))
                }
                .font(.caption.monospacedDigit())
                .foregroundStyle(.secondary)
            }
            .padding(.top, 16)

            HStack {
                Button { player.previous() } label: { Image(systemName: "backward.end.fill").font(.title) }
                Spacer()
                Button { player.skip(-15) } label: { Image(systemName: "gobackward.15").font(.title) }
                Spacer()
                Button { player.togglePlayPause() } label: {
                    Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                        .font(.title)
                        .foregroundStyle(.black)
                        .frame(width: 72, height: 72)
                        .background(Circle().fill(.white))
                }
                Spacer()
                Button { player.skip(15) } label: { Image(systemName: "goforward.15").font(.title) }
                Spacer()
                Button { player.next() } label: { Image(systemName: "forward.end.fill").font(.title) }
            }
            .buttonStyle(.plain)
            .padding(.vertical, 20)

            Spacer(minLength: 12)
        }
        .padding(.horizontal, 26)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(LinearGradient(colors: [player.tint, .black], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
        .presentationBackground(.black)
        .sheet(isPresented: $recordingNote) { RecorderSheet() }
        .sheet(isPresented: $showingLyrics) { LyricsView() }
    }
}

// MARK: Settings

enum Autoplay {
    static var enabled: Bool { UserDefaults.standard.object(forKey: "autoplay") as? Bool ?? true }
}

struct SettingsView: View {
    @EnvironmentObject private var credentials: Credentials
    @EnvironmentObject private var downloads: Downloads
    @EnvironmentObject private var library: Library
    @EnvironmentObject private var learning: Learning
    @State private var preparing = false
    @Environment(\.dismiss) private var dismiss
    @AppStorage("autoplay") private var autoplay = true
    @AppStorage("tutorAfterEpisode") private var tutorAfterEpisode = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("Reproducción automática", isOn: $autoplay)
                } footer: {
                    Text("Al terminar la cola, sigue con el episodio sugerido de otro libro.")
                }
                Section {
                    Toggle("Llamada del tutor al terminar un episodio", isOn: $tutorAfterEpisode)
                } footer: {
                    Text("Con conexión, el tutor te llama para repasar el capítulo que acabas de oír. También: “Oye Siri, llama a mi tutor en librocast” o el botón de Acción.")
                }
                Section {
                    Button {
                        preparing = true
                        Task {
                            await library.load(credentials)
                            downloads.download(library.shows.flatMap(\.episodes))
                            await learning.refresh(credentials)
                            preparing = false
                        }
                    } label: {
                        HStack {
                            Text("Preparar para viaje")
                            Spacer()
                            if preparing || !downloads.progress.isEmpty { ProgressView() }
                        }
                    }
                    let episodes = library.shows.flatMap(\.episodes)
                    LabeledContent("Episodios descargados", value: "\(episodes.filter { downloads.isSaved($0) }.count) de \(episodes.count)")
                    LabeledContent("Audio de preguntas", value: "\(learning.audioProgress.done) de \(learning.audioProgress.total)")
                    if let refreshed = learning.lastRefresh {
                        LabeledContent("Preguntas actualizadas", value: refreshed.formatted(date: .abbreviated, time: .shortened))
                    }
                } header: {
                    Text("Sin conexión")
                } footer: {
                    Text("Descarga todos los episodios y el audio de todas las preguntas. Mantén la app abierta hasta que termine; luego prueba unos minutos en modo avión.")
                }
                Section("Descargas") {
                    LabeledContent("Episodios", value: "\(downloads.saved.count)")
                    LabeledContent("Espacio", value: ByteCountFormatter.string(fromByteCount: downloads.bytesUsed, countStyle: .file))
                    if !downloads.saved.isEmpty {
                        Button("Borrar descargas", role: .destructive) { downloads.removeAll() }
                    }
                }
                Section("Servidor") {
                    Text(credentials.server?.host() ?? "—").foregroundStyle(.secondary)
                }
                Section {
                    LabeledContent("Dispositivo", value: credentials.username)
                    Button("Cerrar sesión", role: .destructive) {
                        credentials.signOut()
                        dismiss()
                    }
                } footer: {
                    Text("Para desconectar este iPhone del todo, revoca el dispositivo en la web, en Settings.")
                }
            }
            .navigationTitle("Ajustes")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Listo") { dismiss() } }
            }
        }
    }
}

// MARK: Downloads

struct DownloadButton: View {
    @EnvironmentObject private var downloads: Downloads
    let episode: Episode

    var body: some View {
        Group {
            if let fraction = downloads.progress[episode.id] {
                ProgressView(value: fraction)
                    .progressViewStyle(.circular)
                    .tint(Color.librocast)
                    .scaleEffect(0.7)
            } else if downloads.isSaved(episode) {
                Menu {
                    Button("Borrar descarga", role: .destructive) { downloads.remove(episode) }
                } label: {
                    Image(systemName: "arrow.down.circle.fill").foregroundStyle(Color.librocast)
                }
            } else {
                Button { downloads.download([episode]) } label: {
                    Image(systemName: "arrow.down.circle").foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Descargar")
            }
        }
        .font(.title3)
        .frame(width: 32, height: 36)
    }
}

struct DownloadBookButton: View {
    @EnvironmentObject private var downloads: Downloads
    let episodes: [Episode]

    var body: some View {
        let missing = episodes.filter { !downloads.isSaved($0) }
        Button { downloads.download(missing) } label: {
            Image(systemName: missing.isEmpty ? "arrow.down.circle.fill" : "arrow.down.circle")
                .font(.title)
                .foregroundStyle(missing.isEmpty ? Color.librocast : .secondary)
        }
        .buttonStyle(.plain)
        .disabled(missing.isEmpty)
        .accessibilityLabel(missing.isEmpty ? "Libro descargado" : "Descargar libro")
    }
}

func minutes(_ seconds: Double) -> String {
    guard seconds.isFinite, seconds >= 0 else { return "0:00" }
    let s = Int(seconds)
    return String(format: "%d:%02d", s / 60, s % 60)
}

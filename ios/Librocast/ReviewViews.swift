import AppIntents
import SwiftUI

// MARK: Review tab

struct ReviewHome: View {
    @EnvironmentObject private var learning: Learning
    @EnvironmentObject private var credentials: Credentials
    /// Presenting by item hands the cards to the session; a flag plus separate state can show it empty.
    @State private var batch: Batch?

    struct Batch: Identifiable {
        let id = UUID()
        let cards: [ReviewCard]
    }

    var body: some View {
        let due = learning.dueCards.count
        let fresh = learning.newCards.count
        let streak = learning.streak
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Text("Repaso").font(.largeTitle.bold())

                HStack(spacing: 12) {
                    stat("\(streak.days)", streak.days == 1 ? "día seguido" : "días seguidos", "flame.fill")
                    stat("\(due)", "pendientes", "clock.arrow.circlepath")
                    stat("\(fresh)", "nuevas hoy", "sparkles")
                }
                if streak.freezeUsed {
                    Text("Un día sin repasar esta semana quedó cubierto; la racha sigue.")
                        .font(.caption).foregroundStyle(.secondary)
                }

                Button {
                    let cards = learning.session()
                    if !cards.isEmpty { batch = Batch(cards: cards) }
                } label: {
                    Text(due + fresh == 0 ? "Nada que repasar ahora" : "Empezar repaso (\(min(20, due + fresh)))")
                        .bold()
                        .frame(maxWidth: .infinity, minHeight: 54)
                        .foregroundStyle(.black)
                        .background(Capsule().fill(due + fresh == 0 ? Color(white: 0.3) : Color.librocast))
                }
                .buttonStyle(.plain)
                .disabled(due + fresh == 0)

                Button { NotificationCenter.default.post(name: .startTutorCall, object: nil) } label: {
                    Label("Llamada con el tutor", systemImage: "phone.fill").bold()
                        .frame(maxWidth: .infinity, minHeight: 54)
                        .background(Capsule().stroke(Color.librocast, lineWidth: 2))
                }
                .buttonStyle(.plain)
                Text("Con conexión: un repaso hablado, sin tocar el teléfono. Sin conexión usa el de arriba.")
                    .font(.caption).foregroundStyle(.secondary)
                if !learning.calls.isEmpty {
                    NavigationLink { PastCallsList() } label: {
                        HStack {
                            Label("Llamadas anteriores", systemImage: "clock.arrow.circlepath")
                            Spacer()
                            Text("\(learning.calls.count)").foregroundStyle(.secondary)
                            Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
                        }
                        .padding(14)
                        .background(RoundedRectangle(cornerRadius: 12).fill(Color(white: 0.12)))
                    }
                    .buttonStyle(.plain)
                }

                if !learning.mastery.isEmpty {
                    NavigationLink { MasteryList() } label: { MasterySummary(concepts: learning.mastery) }
                        .buttonStyle(.plain)
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("Cómo funciona").font(.headline)
                    Text("Cuando terminas un episodio se abren sus preguntas. Escucha la pregunta, responde en voz alta o mentalmente, oye la respuesta y di qué tal te fue: las que fallas vuelven pronto y las que dominas se espacian.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    if learning.lockedCount > 0 {
                        Text("\(learning.lockedCount) preguntas esperan a que termines sus episodios.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    Text("\(learning.learningCount) de \(learning.totalQuestions) preguntas en aprendizaje.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            .padding(20)
        }
        .background(LinearGradient(colors: [Color(red: 0.3, green: 0.18, blue: 0.45), .black], startPoint: .top, endPoint: .center).ignoresSafeArea())
        .refreshable { await learning.refresh(credentials) }
        .fullScreenCover(item: $batch) { ReviewSession(cards: $0.cards) }
    }

    private func stat(_ value: String, _ label: String, _ icon: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Image(systemName: icon).foregroundStyle(Color.librocast)
            Text(value).font(.title.bold()).monospacedDigit()
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color(white: 0.14)))
    }
}

// MARK: Progress

enum MasteryLevel: String, CaseIterable {
    case fragile, progress, new, solid

    var label: String {
        switch self {
        case .new: "Nuevo"
        case .fragile: "Frágil"
        case .progress: "En progreso"
        case .solid: "Afianzado"
        }
    }

    var color: Color {
        switch self {
        case .new: Color(white: 0.55)
        case .fragile: .red
        case .progress: .orange
        case .solid: .green
        }
    }
}

struct MasterySummary: View {
    let concepts: [MasteryConcept]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Tu progreso").font(.headline)
                Spacer()
                Text("\(concepts.count) conceptos").font(.caption).foregroundStyle(.secondary)
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
            }
            // One bar, split by level, so the balance reads at a glance.
            GeometryReader { geo in
                HStack(spacing: 2) {
                    ForEach(MasteryLevel.allCases, id: \.self) { level in
                        let n = concepts.filter { $0.level == level.rawValue }.count
                        if n > 0 {
                            Rectangle().fill(level.color).frame(width: geo.size.width * Double(n) / Double(max(concepts.count, 1)))
                        }
                    }
                }
            }
            .frame(height: 8)
            .clipShape(Capsule())
            HStack(spacing: 12) {
                ForEach(MasteryLevel.allCases, id: \.self) { level in
                    HStack(spacing: 4) {
                        Circle().fill(level.color).frame(width: 8, height: 8)
                        Text("\(level.label) \(concepts.filter { $0.level == level.rawValue }.count)").font(.caption)
                    }
                }
            }
            .foregroundStyle(.secondary)
        }
        .padding(14)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color(white: 0.14)))
    }
}

struct MasteryList: View {
    @EnvironmentObject private var learning: Learning

    var body: some View {
        let books = Array(Set(learning.mastery.map(\.book))).sorted()
        List {
            ForEach(books, id: \.self) { book in
                Section(book) {
                    ForEach(learning.mastery.filter { $0.book == book }) { concept in
                        let level = MasteryLevel(rawValue: concept.level) ?? .new
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Circle().fill(level.color).frame(width: 10, height: 10)
                                Text(concept.name).font(.subheadline.weight(.semibold))
                                Spacer()
                                Text(concept.recall.map { "\(Int(($0 * 100).rounded()))%" } ?? level.label)
                                    .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                            }
                            Text(concept.summary).font(.caption).foregroundStyle(.secondary).lineLimit(3)
                            if let note = concept.lastNote, !note.isEmpty {
                                Text("Última vez: \(note)").font(.caption2).foregroundStyle(.orange)
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Conceptos")
    }
}

// MARK: Past calls

struct PastCallsList: View {
    @EnvironmentObject private var learning: Learning
    @EnvironmentObject private var credentials: Credentials

    var body: some View {
        List(learning.calls) { call in
            NavigationLink { PastCallView(call: call) } label: {
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(call.date.formatted(.dateTime.weekday(.wide).day().month(.wide).hour().minute()))
                            .font(.subheadline.weight(.semibold))
                        Spacer()
                        Text("\(max(1, call.durationS / 60)) min").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                    }
                    if let summary = call.summary {
                        Text(summary).font(.caption).foregroundStyle(.secondary).lineLimit(3)
                    }
                }
            }
        }
        .navigationTitle("Llamadas")
        .refreshable { await learning.refreshCalls(credentials) }
        .task { await learning.refreshCalls(credentials) }
    }
}

struct PastCallView: View {
    let call: PastCall

    var body: some View {
        List {
            if let summary = call.summary {
                Section("Resumen") { Text(summary) }
            }
            if !call.topics.isEmpty {
                Section("Temas") {
                    ForEach(call.topics, id: \.self) { topic in
                        HStack {
                            Text(topic.name)
                            Spacer()
                            Text(Self.rating(topic.rating)).font(.caption.weight(.semibold)).foregroundStyle(Self.color(topic.rating))
                        }
                    }
                }
            }
            items("Quedó pendiente", call.pending, "questionmark.circle")
            items("Tus ideas", call.ideas, "lightbulb")
            items("Quieres explorar", call.interests, "sparkle.magnifyingglass")
        }
        .navigationTitle(call.date.formatted(.dateTime.day().month(.abbreviated).hour().minute()))
    }

    @ViewBuilder
    private func items(_ title: String, _ list: [String], _ icon: String) -> some View {
        if !list.isEmpty {
            Section(title) {
                ForEach(list, id: \.self) { Label($0, systemImage: icon) }
            }
        }
    }

    /// The same words as the quiz buttons, so a rating reads the same everywhere.
    private static func rating(_ value: Int) -> String {
        switch value {
        case 1: "Otra vez"
        case 2: "Difícil"
        case 3: "Bien"
        default: "Fácil"
        }
    }

    private static func color(_ value: Int) -> Color {
        switch value {
        case 1: .red
        case 2: .orange
        case 3: .green
        default: .blue
        }
    }
}

// MARK: Session

struct ReviewSession: View {
    @EnvironmentObject private var learning: Learning
    @EnvironmentObject private var player: Player
    @Environment(\.dismiss) private var dismiss
    @StateObject private var audio = QuizAudio()
    @State var cards: [ReviewCard]
    @State private var index = 0
    @State private var revealed = false
    @State private var done = 0

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button { audio.stop(); dismiss() } label: { Image(systemName: "xmark").font(.title3.weight(.semibold)) }
                Spacer()
                Text(index < cards.count ? "\(index + 1) de \(cards.count)" : "").font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
            }
            .buttonStyle(.plain)
            ProgressView(value: Double(done), total: Double(max(cards.count, 1))).tint(Color.librocast).padding(.top, 12)

            if index < cards.count {
                card(cards[index])
            } else {
                Spacer()
                VStack(spacing: 12) {
                    Image(systemName: "checkmark.seal.fill").font(.system(size: 56)).foregroundStyle(Color.librocast)
                    Text("Repaso hecho").font(.title.bold())
                    Text("\(done) respuestas. Racha: \(learning.streak.days) días.").foregroundStyle(.secondary)
                    Button("Cerrar") { dismiss() }.buttonStyle(.borderedProminent).padding(.top, 8)
                }
                Spacer()
            }
        }
        .padding(22)
        .background(Color.black.ignoresSafeArea())
        .onAppear {
            // The episode would talk over the question.
            if player.isPlaying { player.togglePlayPause() }
            playQuestion()
        }
    }

    private func card(_ card: ReviewCard) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            Spacer(minLength: 12)
            Text("\(card.bookTitle) · \(card.concept)").font(.caption.weight(.semibold)).foregroundStyle(Color.librocast)
            Text(card.item.question).font(.title2.bold())
            Button { audio.play(learning.localAudio(card, "q")) } label: {
                Label("Escuchar la pregunta", systemImage: "speaker.wave.2.fill")
            }
            .buttonStyle(.plain).foregroundStyle(.secondary)

            if revealed {
                Divider().overlay(Color(white: 0.3))
                Text(card.item.answer).font(.title3)
                Button { audio.play(learning.localAudio(card, "a")) } label: {
                    Label("Escuchar la respuesta", systemImage: "speaker.wave.2.fill")
                }
                .buttonStyle(.plain).foregroundStyle(.secondary)
            }
            Spacer()
            if revealed {
                Text("¿Qué tal te fue?").font(.subheadline).foregroundStyle(.secondary)
                HStack(spacing: 8) {
                    rate(.again, "Otra vez", .red, card)
                    rate(.hard, "Difícil", .orange, card)
                    rate(.good, "Bien", .green, card)
                    rate(.easy, "Fácil", .blue, card)
                }
            } else {
                Button {
                    revealed = true
                    audio.play(learning.localAudio(card, "a"))
                } label: {
                    Text("Mostrar respuesta").bold().frame(maxWidth: .infinity, minHeight: 54)
                        .foregroundStyle(.black).background(Capsule().fill(Color.librocast))
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func rate(_ rating: FSRS.Rating, _ title: String, _ color: Color, _ card: ReviewCard) -> some View {
        Button {
            learning.answer(card, rating)
            done += 1
            // Missed questions come back at the end of this same session.
            if rating == .again { cards.append(card) }
            revealed = false
            index += 1
            playQuestion()
        } label: {
            VStack(spacing: 2) {
                Text(title).font(.subheadline.bold())
                Text(FSRS.label(learning.state(card.id), rating)).font(.caption2).opacity(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: 56)
            .foregroundStyle(.white)
            .background(RoundedRectangle(cornerRadius: 12).fill(color.opacity(0.35)))
        }
        .buttonStyle(.plain)
    }

    private func playQuestion() {
        guard index < cards.count else { audio.stop(); return }
        audio.play(learning.localAudio(cards[index], "q"))
    }
}

// MARK: Notes

struct NotesView: View {
    @EnvironmentObject private var notes: Notes
    @EnvironmentObject private var credentials: Credentials

    var body: some View {
        List {
            if notes.notes.isEmpty {
                ContentUnavailableView("Sin notas", systemImage: "mic",
                                       description: Text("Toca el micrófono en el reproductor, o usa el botón de Acción con el atajo “Grabar nota en librocast”."))
            }
            ForEach(notes.notes) { note in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(note.recordedAt, style: .date).font(.caption)
                        Text(note.recordedAt, style: .time).font(.caption)
                        Spacer()
                        if note.fromTutor == true {
                            Label("Del tutor", systemImage: "phone.fill").font(.caption)
                        } else {
                            Text(minutes(note.duration)).font(.caption.monospacedDigit())
                        }
                    }
                    .foregroundStyle(.secondary)
                    if let title = note.episodeTitle {
                        Text(title + (note.position.map { " · \(minutes($0))" } ?? "")).font(.caption).foregroundStyle(Color.librocast).lineLimit(1)
                    }
                    Text(note.transcript ?? (note.failed ? "No se pudo transcribir." : note.uploaded ? "Transcribiendo…" : "Se subirá al tener conexión."))
                        .foregroundStyle(note.transcript == nil ? .secondary : .primary)
                }
                .swipeActions { Button("Borrar", role: .destructive) { notes.delete(note, credentials: credentials) } }
            }
        }
        .navigationTitle("Notas")
        .refreshable { await notes.sync(credentials) }
    }
}

struct RecorderSheet: View {
    @EnvironmentObject private var notes: Notes
    @EnvironmentObject private var player: Player
    @EnvironmentObject private var credentials: Credentials
    @Environment(\.dismiss) private var dismiss
    @State private var failed = false
    @State private var resumeAfter = false

    var body: some View {
        VStack(spacing: 24) {
            Text(player.current?.episode.title ?? "Nota de voz").font(.headline).lineLimit(2).multilineTextAlignment(.center)
            Text(minutes(notes.elapsed)).font(.system(size: 56, weight: .bold).monospacedDigit())
            if failed {
                Text("Permite el micrófono en Ajustes → librocast.").foregroundStyle(.red)
            }
            Button {
                notes.stop()
                if resumeAfter { player.togglePlayPause() }
                Task { await notes.sync(credentials) }
                dismiss()
            } label: {
                Image(systemName: "stop.circle.fill").font(.system(size: 80)).foregroundStyle(Color.librocast)
            }
            .buttonStyle(.plain)
            Text("Toca para guardar").font(.caption).foregroundStyle(.secondary)
        }
        .padding(30)
        .presentationDetents([.medium])
        .task {
            resumeAfter = player.isPlaying
            if player.isPlaying { player.togglePlayPause() }
            failed = !(await notes.start(episode: player.current?.episode, title: player.current?.episode.title, position: player.current == nil ? nil : player.elapsed))
        }
    }
}

// MARK: Action Button / Shortcuts

extension Notification.Name {
    static let recordNote = Notification.Name("librocast.recordNote")
}

/// Bind it to the Action Button (Settings → Action Button → Shortcut) to start a voice note
/// straight away, even from the lock screen after unlocking.
struct RecordNoteIntent: AppIntent {
    static let title: LocalizedStringResource = "Grabar nota en librocast"
    static let description = IntentDescription("Abre librocast grabando una nota de voz sobre lo que escuchas.")
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        NotificationCenter.default.post(name: .recordNote, object: nil)
        return .result()
    }
}

struct LibrocastShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: RecordNoteIntent(), phrases: ["Grabar nota en \(.applicationName)"], shortTitle: "Grabar nota", systemImageName: "mic.fill")
        AppShortcut(intent: TutorCallIntent(), phrases: ["Llama a mi tutor en \(.applicationName)", "Repaso por voz en \(.applicationName)"],
                    shortTitle: "Llamar al tutor", systemImageName: "phone.fill")
    }
}

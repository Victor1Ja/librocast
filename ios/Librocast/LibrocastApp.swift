import SwiftUI

@main
struct LibrocastApp: App {
    @StateObject private var player = Player()
    @StateObject private var credentials = Credentials()
    @StateObject private var library = Library()
    @StateObject private var likes = Likes()
    @StateObject private var sync = Sync()
    @StateObject private var downloads = Downloads()
    @StateObject private var learning = Learning()
    @StateObject private var notes = Notes()
    @StateObject private var tutor = TutorCall()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(player)
                .environmentObject(credentials)
                .environmentObject(library)
                .environmentObject(likes)
                .environmentObject(sync)
                .environmentObject(downloads)
                .environmentObject(learning)
                .environmentObject(notes)
                .environmentObject(tutor)
                .preferredColorScheme(.dark)
                .tint(.librocast)
        }
    }
}

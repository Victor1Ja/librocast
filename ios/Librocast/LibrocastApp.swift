import SwiftUI

@main
struct LibrocastApp: App {
    @StateObject private var player = Player()
    @StateObject private var credentials = Credentials()
    @StateObject private var library = Library()
    @StateObject private var likes = Likes()
    @StateObject private var sync = Sync()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(player)
                .environmentObject(credentials)
                .environmentObject(library)
                .environmentObject(likes)
                .environmentObject(sync)
                .preferredColorScheme(.dark)
                .tint(.librocast)
        }
    }
}

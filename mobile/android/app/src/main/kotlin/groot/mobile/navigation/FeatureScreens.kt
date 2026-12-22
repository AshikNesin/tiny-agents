package groot.mobile.navigation

import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import groot.mobile.AppContainer
import groot.mobile.feature.artifacts.ArtifactRoute
import groot.mobile.feature.artifacts.ArtifactsRoute
import groot.mobile.feature.bots.BotEditorRoute
import groot.mobile.feature.live.LivePageRoute
import groot.mobile.feature.live.LiveRoute
import groot.mobile.feature.live.LiveTarget
import groot.mobile.feature.manage.ConnectionsRoute
import groot.mobile.feature.manage.MemoryRoute
import groot.mobile.feature.manage.PeopleRoute
import groot.mobile.feature.settings.NotificationPrefsRoute
import groot.mobile.feature.manage.SkillsRoute
import groot.mobile.feature.manage.TaskRoute
import groot.mobile.feature.manage.TasksRoute
import groot.mobile.feature.manage.TasksTab
import groot.mobile.feature.manage.VaultItemRoute
import groot.mobile.feature.manage.VaultNewItemRoute
import groot.mobile.feature.manage.VaultRoute
import groot.mobile.feature.terminal.TerminalRoute
import kotlinx.coroutines.launch

internal fun NavGraphBuilder.featureScreens(container: AppContainer, navigate: (String) -> Unit, leave: (NavBackStackEntry) -> Unit) {
    composable(Routes.BOT_NEW) { entry ->
        val back = { leave(entry) }
        ScreenContainer { BotEditorRoute(container, botId = null, onBack = back) }
    }
    composable(Routes.BOT_EDIT) { entry ->
        val back = { leave(entry) }
        ScreenContainer { BotEditorRoute(container, botId = entry.arguments?.getString("botId"), onBack = back) }
    }
    composable(Routes.LIVE_BOT) { entry ->
        val back = { leave(entry) }
        val surface = entry.arguments?.getString("surface").orEmpty()
        val botId = entry.arguments?.getString("botId").orEmpty()
        ScreenContainer {
            LiveRoute(container, LiveTarget(surface, botId = botId), title = if (surface == "browser") "Browser" else "Computer", onBack = back, onPip = {
                container.livePip.open(surface, botId)
                container.scope.launch { container.appPreferences.setLivePip(true) }
                back()
            })
        }
    }
    composable(Routes.LIVE_PAGE) { entry ->
        val back = { leave(entry) }
        val surface = entry.arguments?.getString("surface").orEmpty()
        ScreenContainer { LivePageRoute(container, surface, onOpen = { navigate(Routes.liveProfile(surface, it)) }, onBack = back) }
    }
    composable(Routes.LIVE_PROFILE) { entry ->
        val back = { leave(entry) }
        val surface = entry.arguments?.getString("surface").orEmpty()
        val profile = entry.arguments?.getString("profile").orEmpty()
        ScreenContainer { LiveRoute(container, LiveTarget(surface, profile = profile), title = if (surface == "browser") "Browser" else "Computer", onBack = back) }
    }
    composable(Routes.ARTIFACTS) { entry ->
        val back = { leave(entry) }
        ScreenContainer { ArtifactsRoute(container, onOpen = { navigate(Routes.artifact(it.botId, it.id, null)) }, onBack = back) }
    }
    composable(
        Routes.ARTIFACT,
        arguments = listOf(navArgument("v") { type = NavType.StringType; nullable = true; defaultValue = null }),
    ) { entry ->
        val back = { leave(entry) }
        val botId = entry.arguments?.getString("botId").orEmpty()
        val artifactId = entry.arguments?.getString("artifactId").orEmpty()
        val seq = entry.arguments?.getString("v")?.toIntOrNull()
        ScreenContainer { ArtifactRoute(container, botId, artifactId, seq, onBack = back) }
    }
    composable(Routes.TERMINAL) { entry ->
        val back = { leave(entry) }
        ScreenContainer { TerminalRoute(container, back) }
    }
    composable(
        Routes.TASKS_TAB,
        arguments = listOf(
            navArgument("tab") { type = NavType.StringType; nullable = true; defaultValue = null },
            navArgument("bot") { type = NavType.StringType; nullable = true; defaultValue = null },
        ),
    ) { entry ->
        val back = { leave(entry) }
        val tab = when (entry.arguments?.getString("tab")) {
            Routes.SCHEDULED_TAB -> TasksTab.Scheduled
            Routes.DONE_TAB -> TasksTab.Done
            else -> TasksTab.Open
        }
        ScreenContainer {
            TasksRoute(container, initialTab = tab, initialBot = entry.arguments?.getString("bot"), onOpenTask = { navigate(Routes.task(it)) }, onBack = back)
        }
    }
    composable(Routes.TASK) { entry ->
        val back = { leave(entry) }
        ScreenContainer {
            TaskRoute(container, entry.arguments?.getString("taskId").orEmpty(), onBack = back)
        }
    }
    composable(Routes.SKILLS) { entry ->
        val back = { leave(entry) }
        ScreenContainer { SkillsRoute(container, back) }
    }
    composable(
        Routes.MEMORY,
        arguments = listOf(navArgument("botId") { type = NavType.StringType; nullable = true; defaultValue = null }),
    ) { entry ->
        val back = { leave(entry) }
        ScreenContainer { MemoryRoute(container, initialBotId = entry.arguments?.getString("botId"), onBack = back) }
    }
    composable(Routes.CONNECTIONS) { entry ->
        val back = { leave(entry) }
        ScreenContainer { ConnectionsRoute(container, back) }
    }
    composable(Routes.VAULT) { entry ->
        val back = { leave(entry) }
        ScreenContainer { VaultRoute(container, onOpen = { navigate(Routes.vaultItem(it)) }, onNew = { navigate(Routes.vaultNew(it)) }, onBack = back) }
    }
    composable(Routes.VAULT_NEW) { entry ->
        val back = { leave(entry) }
        ScreenContainer {
            VaultNewItemRoute(container, entry.arguments?.getString("kind").orEmpty(), onSaved = { handle ->
                back()
                navigate(Routes.vaultItem(handle))
            }, onBack = back)
        }
    }
    composable(Routes.VAULT_ITEM) { entry ->
        val back = { leave(entry) }
        ScreenContainer {
            VaultItemRoute(container, entry.arguments?.getString("handle").orEmpty(), onRenamed = { handle ->
                back()
                navigate(Routes.vaultItem(handle))
            }, onGone = back, onBack = back)
        }
    }
    composable(Routes.PEOPLE) { entry ->
        val back = { leave(entry) }
        ScreenContainer { PeopleRoute(container, back) }
    }
    composable(Routes.NOTIFICATIONS) { entry ->
        val back = { leave(entry) }
        ScreenContainer { NotificationPrefsRoute(container, back) }
    }
}

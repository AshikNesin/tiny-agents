package groot.mobile.navigation

import android.net.Uri

object Routes {
    const val HOME = "home"
    const val SETTINGS = "settings"
    const val ABOUT = "about"
    const val PEOPLE = "people"
    const val NOTIFICATIONS = "settings/notifications"

    const val BOT_NEW = "bot/new"
    const val BOT_EDIT = "bot/{botId}/edit"

    const val LIVE_BOT = "live/{surface}/bot/{botId}"
    const val LIVE_PAGE = "live/{surface}"
    const val LIVE_PROFILE = "live/{surface}/profile/{profile}"

    const val TERMINAL = "terminal"
    const val TASKS = "tasks"
    const val TASKS_TAB = "tasks?tab={tab}&bot={bot}"
    const val SCHEDULED_TAB = "scheduled"
    const val DONE_TAB = "done"
    const val TASK = "tasks/{taskId}"
    const val SKILLS = "skills"
    const val MEMORY = "memory?botId={botId}"
    const val CONNECTIONS = "connections"
    const val VAULT = "vault"
    const val VAULT_NEW = "vault/new/{kind}"
    const val VAULT_ITEM = "vault/items/{handle}"

    const val ARTIFACTS = "artifacts"
    const val ARTIFACT = "artifacts/{botId}/{artifactId}?v={v}"

    const val CODE_THREAD = "code/thread/{threadId}"
    const val CODE_CHANGES = "code/thread/{threadId}/changes"
    const val CODE_PR = "code/thread/{threadId}/pr"
    const val REVIEW = "reviews/{reviewId}"

    fun botEdit(botId: String) = "bot/${Uri.encode(botId)}/edit"
    fun liveBot(surface: String, botId: String) = "live/$surface/bot/${Uri.encode(botId)}"
    fun livePage(surface: String) = "live/$surface"
    fun liveProfile(surface: String, profile: String) = "live/$surface/profile/${Uri.encode(profile)}"
    fun tasks(tab: String? = null, bot: String? = null): String {
        val query = listOfNotNull(tab?.let { "tab=${Uri.encode(it)}" }, bot?.let { "bot=${Uri.encode(it)}" })
        return if (query.isEmpty()) TASKS else "$TASKS?${query.joinToString("&")}"
    }
    fun task(taskId: String) = "tasks/${Uri.encode(taskId)}"
    fun codeThread(threadId: String) = "code/thread/${Uri.encode(threadId)}"
    fun codeChanges(threadId: String) = "code/thread/${Uri.encode(threadId)}/changes"
    fun codePr(threadId: String) = "code/thread/${Uri.encode(threadId)}/pr"
    fun review(reviewId: String) = "reviews/${Uri.encode(reviewId)}"
    fun vaultNew(kind: String) = "vault/new/${Uri.encode(kind)}"
    fun vaultItem(handle: String) = "vault/items/${Uri.encode(handle)}"
    fun artifact(botId: String, artifactId: String, seq: Int?) =
        "artifacts/${Uri.encode(botId)}/${Uri.encode(artifactId)}" + (seq?.let { "?v=$it" } ?: "")
    fun memory(botId: String?) = if (botId == null) "memory" else "memory?botId=${Uri.encode(botId)}"
}

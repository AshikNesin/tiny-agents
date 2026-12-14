package groot.mobile.data

import groot.mobile.navigation.Routes
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.getAndUpdate

sealed interface AppLink {
    data class Chat(val botId: String, val focusTaskId: Int? = null) : AppLink

    data class CredentialRequest(val taskId: Int) : AppLink

    data class Screen(val route: String) : AppLink
}

private const val UTF_8 = "UTF-8"

private val FOCUS = Regex("^(approval|question|takeover):(\\d+)$")

fun parseAppLink(url: String, serverUrl: String?): AppLink? {
    val uri = runCatching { URI(url) }.getOrNull() ?: return null
    if (uri.scheme != "https" && uri.scheme != "http") return null
    if (serverUrl != null) {
        val server = runCatching { URI(serverUrl) }.getOrNull() ?: return null
        if (!server.host.equals(uri.host, ignoreCase = true)) return null
    }
    val segments = uri.rawPath.orEmpty().split('/').filter { it.isNotEmpty() }.map { URLDecoder.decode(it, UTF_8) }
    val query = uri.rawQuery.orEmpty().split('&').mapNotNull { pair ->
        val (key, value) = pair.split('=', limit = 2).takeIf { it.size == 2 } ?: return@mapNotNull null
        URLDecoder.decode(key, UTF_8) to URLDecoder.decode(value, UTF_8)
    }.toMap()
    return when {
        segments.isEmpty() -> AppLink.Screen(Routes.HOME)
        segments[0] == "chats" && segments.size == 2 -> AppLink.Chat(
            botId = segments[1],
            focusTaskId = query["focus"]?.let { FOCUS.matchEntire(it) }?.groupValues?.get(2)?.toIntOrNull(),
        )
        segments.size == 3 && segments[0] == "vault" && segments[1] == "requests" -> segments[2].toIntOrNull()?.let { AppLink.CredentialRequest(it) }
        segments == listOf("vault") -> AppLink.Screen(Routes.VAULT)
        segments.size == 3 && segments[0] == "vault" && segments[1] == "items" -> AppLink.Screen(Routes.vaultItem(segments[2]))
        segments == listOf("routines") -> AppLink.Screen(Routes.tasks(Routes.SCHEDULED_TAB))
        segments == listOf("tasks") -> AppLink.Screen(
            Routes.tasks(query["tab"]?.takeIf { it == Routes.SCHEDULED_TAB || it == Routes.DONE_TAB }, query["bot"]?.takeIf { it.isNotBlank() }),
        )
        segments.firstOrNull() == "traces" && segments.size <= 2 -> AppLink.Screen(Routes.TASKS)
        segments.size == 2 && segments[0] == "tasks" -> AppLink.Screen(Routes.task(segments[1]))
        segments == listOf("artifacts") -> AppLink.Screen(Routes.ARTIFACTS)
        segments.size == 3 && segments[0] == "artifacts" ->
            AppLink.Screen(Routes.artifact(segments[1], segments[2], query["v"]?.toIntOrNull()))
        segments == listOf("code") || segments == listOf("code", "new") || segments == listOf("code", "reviews") -> AppLink.Screen(Routes.TASKS)
        segments.size == 2 && segments[0] == "reviews" -> AppLink.Screen(Routes.review(segments[1]))
        segments.size == 3 && segments[0] == "code" && segments[1] == "reviews" -> AppLink.Screen(Routes.review(segments[2]))
        segments.size == 3 && segments[0] == "code" && segments[1] == "t" -> AppLink.Screen(Routes.codeThread(segments[2]))
        else -> null
    }
}

fun artifactLink(botId: String, artifactId: String, seq: Int): String =
    "/artifacts/${URLEncoder.encode(botId, UTF_8)}/${URLEncoder.encode(artifactId, UTF_8)}?v=$seq"

data class ChatFocus(val botId: String, val taskId: Int)

class AppLinks {
    private val _pending = MutableStateFlow<AppLink?>(null)
    val pending: StateFlow<AppLink?> = _pending.asStateFlow()

    private val _focus = MutableStateFlow<ChatFocus?>(null)
    val focus: StateFlow<ChatFocus?> = _focus.asStateFlow()

    fun open(link: AppLink) {
        _pending.value = link
    }

    fun take(): AppLink? = _pending.getAndUpdate { null }

    fun focus(botId: String, taskId: Int) {
        _focus.value = ChatFocus(botId, taskId)
    }

    fun clearFocus() {
        _focus.value = null
    }
}

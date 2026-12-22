package groot.mobile.data.chat

import groot.mobile.data.Notices
import groot.mobile.data.api.ApiException
import groot.mobile.data.api.AttachmentRef
import groot.mobile.data.api.BotStreamEvent
import groot.mobile.data.api.SseSignal
import groot.mobile.data.api.TinyAgentsApi
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.getAndUpdate
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.UUID

data class OwnerSubmission(
    val text: String,
    val attachments: List<AttachmentRef> = emptyList(),
    val mentions: List<String> = emptyList(),
    val whenBusy: String = "followUp",
)

class ChatStore(
    private val api: TinyAgentsApi,
    private val scope: CoroutineScope,
    private val notices: Notices,
    private val now: () -> Long = System::currentTimeMillis,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) {
    private val _sessions = MutableStateFlow<Map<String, ChatSession>>(emptyMap())
    val sessions: StateFlow<Map<String, ChatSession>> = _sessions.asStateFlow()

    private val _pending = MutableStateFlow<Set<String>>(emptySet())
    val pending: StateFlow<Set<String>> = _pending.asStateFlow()

    private val streams = HashMap<String, Job>()

    private fun dispatch(key: String, action: ChatAction) {
        _sessions.update { sessions ->
            val session = sessions[key] ?: return@update sessions
            val next = reduceChat(session, action)
            if (next === session) sessions else sessions + (key to next)
        }
    }

    fun open(botId: String, unreadFrom: Long?) {
        if (streams.containsKey(botId)) return
        _sessions.update { it + (botId to reduceChat(it[botId] ?: ChatSession(unreadFrom = unreadFrom), ChatAction.Opened)) }
        streams[botId] = scope.launch {
            api.botStream(botId).collect { signal ->
                when (signal) {
                    SseSignal.Open -> dispatch(botId, ChatAction.StreamOpen)
                    SseSignal.Drop -> dispatch(botId, ChatAction.StreamDrop)
                    is SseSignal.Event -> BotStreamEvent.from(signal.json)?.let { dispatch(botId, ChatAction.Stream(it)) }
                }
            }
        }
    }

    fun close(botId: String) {
        streams.remove(botId)?.cancel()
        dispatch(botId, ChatAction.Closed)
    }

    fun clear() {
        streams.values.forEach { it.cancel() }
        streams.clear()
        _sessions.value = emptyMap()
        _pending.value = emptySet()
    }

    suspend fun send(botId: String, submission: OwnerSubmission): Boolean {
        val echo = Echo(requestId = newId(), text = submission.text, createdAt = now(), attachments = submission.attachments)
        dispatch(botId, ChatAction.AddEcho(echo))
        var retryMs = FIRST_RETRY_MS
        while (true) {
            try {
                api.sendMessage(
                    botId = botId,
                    requestId = echo.requestId,
                    text = submission.text,
                    attachments = submission.attachments.map { it.uploadId },
                    mentions = submission.mentions,
                    whenBusy = submission.whenBusy,
                )
                return true
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                dispatch(botId, ChatAction.EchoRefused(echo.requestId))
                notices.showError(e, "Could not send the message.")
                return false
            } catch (e: Exception) {
                dispatch(botId, ChatAction.EchoOffline(echo.requestId))
                delay(retryMs)
                retryMs = (retryMs * 2).coerceAtMost(MAX_RETRY_MS)
                dispatch(botId, ChatAction.EchoRetry(echo.requestId))
            }
        }
    }

    fun stop(botId: String) = once(stopKey(botId), "Could not stop the reply.") {
        try {
            api.abort(botId)
        } finally {
            _pending.update { it - stopKey(botId) }
        }
    }

    fun withdraw(botId: String, requestId: String) = once(requestId, "Could not cancel the message.") {
        try {
            api.withdrawMessage(botId, requestId)
        } catch (e: Exception) {
            _pending.update { it - requestId }
            throw e
        }
    }

    private fun once(key: String, failure: String, block: suspend () -> Unit): Job? =
        if (key in _pending.getAndUpdate { it + key }) null else act(failure, block)

    fun setYolo(botId: String, on: Boolean) = act("Could not make tools ask first.") {
        api.setYolo(botId, on)
        dispatch(botId, ChatAction.Stream(BotStreamEvent.Yolo(on)))
    }

    fun loadOlder(key: String) {
        val session = _sessions.value[key] ?: return
        val before = oldestEntryId(session.messages) ?: return
        if (!session.hasMore || session.loadingOlder) return
        dispatch(key, ChatAction.OlderLoading)
        scope.launch {
            try {
                val page = api.history(key, before)
                dispatch(key, ChatAction.OlderPage(before, page))
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                dispatch(key, ChatAction.OlderFailed)
            }
        }
    }

    private fun act(failure: String, block: suspend () -> Unit): Job = scope.launch {
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            notices.showError(e, failure)
        }
    }

    companion object {
        fun stopKey(botId: String): String = "stop:$botId"

        private const val FIRST_RETRY_MS = 2_000L
        private const val MAX_RETRY_MS = 15_000L
    }
}

package groot.mobile.data

import groot.mobile.data.api.BotListEntry
import groot.mobile.data.api.Capability
import groot.mobile.data.api.ConnectionStatus
import groot.mobile.data.api.FeedEvent
import groot.mobile.data.api.ModelsResponse
import groot.mobile.data.api.SseSignal
import groot.mobile.data.api.TinyAgentsApi
import groot.mobile.data.chat.ToolLabels
import groot.mobile.data.tasks.needsYouCount
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class ViewerRole { Owner, Guest }

data class BotsState(
    val bots: List<BotListEntry> = emptyList(),
    val loading: Boolean = true,
    val error: String? = null,
    val models: ModelsResponse = ModelsResponse.Empty,
    val capabilities: List<Capability> = emptyList(),
    val labels: ToolLabels = ToolLabels(),
    val role: ViewerRole? = null,
    val connectionStatus: Map<String, ConnectionStatus> = emptyMap(),
    val tasksNeedingYou: Int = 0,
    val tasksVersion: Int = 0,
) {
    val sorted: List<BotListEntry>
        get() = bots.sortedWith(
            compareByDescending<BotListEntry> { it.pinnedAt != null }
                .thenByDescending { it.pinnedAt ?: 0L }
                .thenByDescending { it.lastActivityAt },
        )

    fun bot(id: String?): BotListEntry? = bots.firstOrNull { it.id == id }

    fun modelName(modelId: String?): String =
        models.models.firstOrNull { it.id == (modelId ?: models.defaultModelId) }?.name ?: "Default model"
}

class BotsStore(
    private val api: TinyAgentsApi,
    private val scope: CoroutineScope,
    private val notices: Notices,
) {
    private val _state = MutableStateFlow(BotsState())
    val state: StateFlow<BotsState> = _state.asStateFlow()

    private var feed: Job? = null
    private var pendingRefresh: Job? = null
    private var staticLoad: Job? = null
    private var staticLoaded = false

    fun start() {
        if (feed != null) return
        feed = scope.launch {
            loadStatic()
            launch { refresh() }
            api.eventsFeed().collect { signal ->
                when (signal) {
                    SseSignal.Open -> {
                        loadStatic()
                        refreshSoon(0)
                        refreshTasks()
                    }
                    is SseSignal.Event -> FeedEvent.from(signal.json)?.let(::onFeed)
                    SseSignal.Drop -> Unit
                }
            }
        }
    }

    fun stop() {
        feed?.cancel()
        feed = null
        pendingRefresh?.cancel()
        staticLoad?.cancel()
        staticLoad = null
        staticLoaded = false
        _state.value = BotsState()
    }

    private fun loadStatic() {
        if (staticLoaded || staticLoad?.isActive == true) return
        staticLoad = scope.launch {
            val role = loadQuietly { if (api.isGuest()) ViewerRole.Guest else ViewerRole.Owner }
            _state.update { it.copy(role = role ?: it.role ?: ViewerRole.Owner) }
            val models = loadQuietly { api.models() }
            if (models != null) _state.update { it.copy(models = models) }
            val capabilities = loadQuietly { api.capabilities() }
            if (capabilities != null) _state.update { it.copy(capabilities = capabilities, labels = ToolLabels.of(capabilities)) }
            staticLoaded = role != null && models != null && capabilities != null
        }
    }

    suspend fun refresh() {
        try {
            val bots = api.bots()
            _state.update { it.copy(bots = bots, loading = false, error = null) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(loading = false, error = e.message ?: "Could not load your bots.") }
        }
    }

    private fun refreshSoon(delayMs: Long = 400) {
        pendingRefresh?.cancel()
        pendingRefresh = scope.launch {
            delay(delayMs)
            refresh()
        }
    }

    private fun onFeed(event: FeedEvent) {
        when (event) {
            is FeedEvent.BusySnapshot ->
                _state.update { state -> state.copy(bots = state.bots.map { it.copy(replying = it.conversationId in event.busy) }) }
            is FeedEvent.Activity -> {
                if (_state.value.bots.none { it.conversationId == event.conversation }) refreshTasks()
                _state.update { state ->
                    state.copy(
                        bots = state.bots.map {
                            if (it.conversationId == event.conversation) {
                                it.copy(replying = event.busy, approvals = event.approvals, questions = event.questions)
                            } else {
                                it
                            }
                        },
                    )
                }
                refreshSoon()
            }
            is FeedEvent.Connection -> _state.update { it.copy(connectionStatus = it.connectionStatus + (event.id to event.status)) }
            FeedEvent.ModelsChanged -> scope.launch { runQuietly { val models = api.models(); _state.update { it.copy(models = models) } } }
            FeedEvent.TasksChanged -> refreshTasks()
        }
    }

    private fun refreshTasks() {
        scope.launch {
            runQuietly {
                val count = needsYouCount(api.tasks())
                _state.update { it.copy(tasksNeedingYou = count, tasksVersion = it.tasksVersion + 1) }
            }
        }
    }

    fun markRead(botId: String) {
        _state.update { state -> state.copy(bots = state.bots.map { if (it.id == botId) it.copy(unread = false) else it }) }
        scope.launch { runQuietly { api.markRead(botId) } }
    }

    fun togglePin(botId: String) {
        val pinned = _state.value.bot(botId)?.pinnedAt == null
        scope.launch {
            try {
                api.pinBot(botId, pinned)
                refresh()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                notices.showError(e, "Could not pin the bot.")
            }
        }
    }

    private suspend fun <T> loadQuietly(load: suspend () -> T): T? =
        try {
            load()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }

    private suspend fun runQuietly(block: suspend () -> Unit) {
        loadQuietly(block)
    }
}

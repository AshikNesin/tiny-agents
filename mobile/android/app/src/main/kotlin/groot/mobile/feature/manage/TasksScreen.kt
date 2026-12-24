package groot.mobile.feature.manage

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.OwnerChoice
import groot.mobile.data.api.BotListEntry
import groot.mobile.data.api.OwnerAnswer
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.Routine
import groot.mobile.data.api.TaskBotRef
import groot.mobile.data.api.TaskState
import groot.mobile.data.api.TaskWait
import groot.mobile.data.chat.ToolLabels
import groot.mobile.data.tasks.DISMISS_REASONS
import groot.mobile.data.tasks.handedLine
import groot.mobile.data.tasks.taskLine
import groot.mobile.data.tasks.taskSections
import groot.mobile.feature.chat.OwnerApprovalCard
import groot.mobile.feature.chat.OwnerQuestionsCard
import groot.mobile.feature.chat.UnknownWaitLine
import groot.mobile.ui.brand.Accents
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.brand.Dims
import groot.mobile.ui.components.AppIcon
import groot.mobile.ui.components.Chip
import groot.mobile.ui.components.DISABLED_ALPHA
import groot.mobile.ui.components.EmptyState
import groot.mobile.ui.components.Field
import groot.mobile.ui.components.HairlineDivider
import groot.mobile.ui.components.IconBtn
import groot.mobile.ui.components.Loadable
import groot.mobile.ui.components.LoadableContent
import groot.mobile.ui.components.map
import groot.mobile.ui.components.MenuRow
import groot.mobile.ui.components.PrimaryButton
import groot.mobile.ui.components.ScreenScaffold
import groot.mobile.ui.components.SecondaryButton
import groot.mobile.ui.components.SectionLabel
import groot.mobile.ui.components.Sheet
import groot.mobile.ui.components.StatusDot
import groot.mobile.ui.components.rememberResource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope

private val PRIORITIES = listOf("low", "medium", "high", "urgent")

enum class TasksTab(val label: String) { Open("Open"), Scheduled("Scheduled"), Done("Done") }

data class TaskDraft(val text: String = "", val botId: String? = null, val watch: Boolean = false)

private val TaskDraftSaver = listSaver<TaskDraft, Any?>(
    save = { listOf(it.text, it.botId, it.watch) },
    restore = { (text, botId, watch) -> TaskDraft(text as String, botId as String?, watch as Boolean) },
)

private const val HAND_OVER = "hand-over"
private const val ADD_OWN = "add-own"
private const val SAVE_TASK = "save"
private const val DELETE_TASK = "delete"

internal fun toggleKey(task: OwnerTask): String = "toggle:${task.id}"

internal fun startKey(task: OwnerTask): String = "start:${task.id}"

internal fun dismissKey(task: OwnerTask): String = "dismiss:${task.id}"

data class BotFilter(val bots: List<BotListEntry> = emptyList(), val only: String? = null, val onPick: (String?) -> Unit = {})

data class TaskListActions(
    val onDraftChange: (TaskDraft) -> Unit,
    val onPickBot: () -> Unit,
    val onHandOver: () -> Unit,
    val onAddOwn: () -> Unit,
    val onToggle: (OwnerTask) -> Unit,
    val onOpen: (OwnerTask) -> Unit,
    val onStart: (OwnerTask) -> Unit,
    val onDismissWithReason: (OwnerTask) -> Unit,
    val onDismiss: (OwnerTask, String?) -> Unit,
    val onDecide: (OwnerTask, Int, Boolean) -> Unit,
    val onAnswer: (OwnerTask, Int, List<OwnerAnswer>?) -> Unit,
    val onRetry: () -> Unit,
    val onBack: () -> Unit,
    val settling: Map<Int, OwnerChoice> = emptyMap(),
    val labels: ToolLabels = ToolLabels(),
    val pending: Set<String> = emptySet(),
)

internal suspend fun loadWaits(
    taskIds: List<String>,
    before: Map<String, List<TaskWait>>,
    load: suspend (String) -> List<TaskWait>,
): Map<String, List<TaskWait>> = coroutineScope {
    taskIds.map { id ->
        async {
            id to try {
                load(id)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                before[id].orEmpty()
            }
        }
    }.awaitAll().toMap()
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TasksRoute(container: AppContainer, initialTab: TasksTab, initialBot: String?, onOpenTask: (String) -> Unit, onBack: () -> Unit) {
    val resource = rememberResource("tasks") { container.api.tasks() }
    val bots by container.bots.state.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableStateOf(initialTab) }
    var only by rememberSaveable { mutableStateOf(initialBot) }
    val routines = rememberResource("routines") { container.api.routines() }
    val routinesState by routines.state.collectAsStateWithLifecycle()
    var routineSheet by remember { mutableStateOf<RoutineSheetState?>(null) }
    var draft by rememberSaveable(stateSaver = TaskDraftSaver) { mutableStateOf(TaskDraft()) }
    var pickingBot by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<OwnerTask?>(null) }
    var alternative by remember { mutableStateOf<Pair<OwnerTask, TaskBotRef>?>(null) }
    var dismissing by remember { mutableStateOf<OwnerTask?>(null) }
    val state by resource.state.collectAsStateWithLifecycle()
    val settling by container.decisions.settling.collectAsStateWithLifecycle()
    val pending by resource.pending.collectAsStateWithLifecycle()
    var answered by remember { mutableIntStateOf(0) }
    LaunchedEffect(bots.tasksVersion) { resource.refresh() }
    val waiting = (state as? Loadable.Ready)?.value.orEmpty().filter { it.state == TaskState.NeedsYou && it.approvals + it.questions > 0 }
    val waits by produceState(emptyMap<String, List<TaskWait>>(), waiting, bots.tasksVersion, answered) {
        value = loadWaits(waiting.map { it.id }, value) { container.api.taskThread(it).waits }
    }
    val settled = {
        answered++
        resource.refresh()
    }
    val actions = TaskListActions(
        onDraftChange = { draft = it },
        onPickBot = { pickingBot = true },
        onHandOver = {
            val sent = draft.copy(text = draft.text.trim(), botId = draft.botId ?: only)
            if (sent.text.isNotEmpty()) {
                val typed = draft
                resource.act(HAND_OVER, "Could not hand that over.", done = { if (draft == typed) draft = TaskDraft(botId = sent.botId) }) {
                    val handed = container.api.handOverTask(sent.text, sent.botId, sent.watch)
                    container.notices.show(handedLine(handed.task.botName, handed.routed))
                    alternative = handed.alternative?.let { handed.task to it }
                }
            }
        },
        onAddOwn = {
            val text = draft.text.trim()
            if (text.isNotEmpty()) {
                val typed = draft
                resource.act(ADD_OWN, "Could not add the task.", done = { if (draft == typed) draft = typed.copy(text = "") }) { container.api.createTask(text) }
            }
        },
        onToggle = { task ->
            resource.act(toggleKey(task), "Could not update the task.") {
                container.api.updateTask(task.id, status = if (task.status == "done") "todo" else "done")
            }
        },
        onOpen = { task -> if (task.botId != null && task.state != TaskState.Suggested) onOpenTask(task.id) else editing = task },
        onStart = { task -> resource.act(startKey(task), "Could not start that.") { container.api.startTask(task.id) } },
        onDismissWithReason = { dismissing = it },
        onDismiss = { task, reason -> resource.act(dismissKey(task), "Could not dismiss that.") { container.api.dismissTask(task.id, reason) } },
        onDecide = { task, waitId, approved ->
            container.decisions.settle(waitId, if (approved) OwnerChoice.Approve else OwnerChoice.Deny, "Could not send your decision.", settled = settled) {
                container.api.decideTaskApproval(task.id, waitId, approved)
            }
        },
        onAnswer = { task, waitId, answers ->
            container.decisions.settle(waitId, if (answers == null) OwnerChoice.Dismiss else OwnerChoice.Answer, "Could not send your answer.", settled = settled) {
                container.api.answerTaskQuestions(task.id, waitId, answers)
            }
        },
        onRetry = resource::retry,
        onBack = onBack,
        settling = settling,
        labels = bots.labels,
        pending = pending,
    )
    TasksScreen(
        state = state,
        tab = tab,
        onTabChange = { tab = it },
        draft = draft,
        botName = bots.bot(draft.botId ?: only)?.name,
        waits = waits,
        actions = actions,
        routines = routinesState,
        routineActions = RoutineListActions(
            canCreate = bots.bots.isNotEmpty(),
            onCreate = { routineSheet = RoutineSheetState.Form(null) },
            onOpen = { routineSheet = RoutineSheetState.Open(it) },
            onRetry = routines::retry,
        ),
        filter = BotFilter(bots.sorted, only, onPick = {
            only = it
            draft = draft.copy(botId = null)
        }),
    )
    RoutineSheets(container, routines, bots.sorted, routineSheet, onSheet = { routineSheet = it })
    if (pickingBot) {
        BotPickerSheet(
            title = "Hand over to",
            bots = bots.bots,
            auto = "Pick a bot for me",
            onPick = { id ->
                pickingBot = false
                draft = draft.copy(botId = id)
            },
            onDismiss = { pickingBot = false },
        )
    }
    alternative?.let { (task, other) ->
        Sheet(onDismiss = { alternative = null }, title = "Sent to ${task.botName ?: "a bot"}") {
            MenuRow(AppIcons.Share, "Move to ${other.name}", summary = "It also fits", onClick = {
                alternative = null
                resource.act("move:${task.id}", "Could not move the task.") {
                    container.api.moveTask(task.id, other.id)
                    container.notices.show("Moved to ${other.name}")
                }
            })
        }
    }
    dismissing?.let { task ->
        Sheet(onDismiss = { dismissing = null }, title = "Why dismiss it?") {
            for (reason in DISMISS_REASONS) {
                MenuRow(AppIcons.Close, reason, onClick = {
                    dismissing = null
                    actions.onDismiss(task, reason)
                })
            }
        }
    }
    editing?.let { task ->
        TaskEditSheet(
            task = task,
            onSave = { title, description, priority ->
                resource.act(SAVE_TASK, "Could not save the task.", done = { editing = null }) { container.api.updateTask(task.id, title = title, description = description, priority = priority) }
            },
            onDelete = {
                resource.act(DELETE_TASK, "Could not delete the task.", done = { editing = null }) { container.api.deleteTask(task.id) }
            },
            onDismiss = { editing = null },
            saving = SAVE_TASK in pending,
            deleting = DELETE_TASK in pending,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun TaskEditSheet(
    task: OwnerTask,
    onSave: (title: String, description: String, priority: String) -> Unit,
    onDelete: () -> Unit,
    onDismiss: () -> Unit,
    saving: Boolean = false,
    deleting: Boolean = false,
) {
    var editTitle by remember(task.id) { mutableStateOf(task.title) }
    var description by remember(task.id) { mutableStateOf(task.description) }
    var priority by remember(task.id) { mutableStateOf(task.priority) }
    var confirmDelete by remember(task.id) { mutableStateOf(false) }
    if (confirmDelete) {
        ConfirmDeleteTask(
            task,
            onConfirm = {
                confirmDelete = false
                onDelete()
            },
            onDismiss = { confirmDelete = false },
        )
        return
    }
    Sheet(onDismiss = onDismiss, title = "Task") {
        Field(editTitle, { editTitle = it }, label = "Title")
        Field(description, { description = it }, label = "Notes", singleLine = false, minLines = 2)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm)) {
            for (option in PRIORITIES) Chip(option.replaceFirstChar { it.uppercase() }, selected = priority == option, onClick = { priority = option })
        }
        Row(horizontalArrangement = Arrangement.spacedBy(S.sm)) {
            PrimaryButton("Save", enabled = editTitle.isNotBlank() && !deleting, loading = saving, onClick = { onSave(editTitle.trim(), description.trim(), priority) })
            SecondaryButton("Delete", destructive = true, enabled = !saving, loading = deleting, onClick = { confirmDelete = true })
        }
    }
}

@Composable
internal fun BotPickerSheet(title: String, bots: List<BotListEntry>, auto: String?, onPick: (String?) -> Unit, onDismiss: () -> Unit) {
    Sheet(onDismiss = onDismiss, title = title) {
        if (auto != null) MenuRow(AppIcons.Sparkle, auto, onClick = { onPick(null) })
        for (bot in bots) MenuRow(AppIcons.User, bot.name, onClick = { onPick(bot.id) })
    }
}

@Composable
fun TasksScreen(
    state: Loadable<List<OwnerTask>>,
    tab: TasksTab,
    onTabChange: (TasksTab) -> Unit,
    draft: TaskDraft,
    botName: String?,
    waits: Map<String, List<TaskWait>>,
    actions: TaskListActions,
    routines: Loadable<List<Routine>>,
    routineActions: RoutineListActions,
    filter: BotFilter = BotFilter(),
) {
    val only = filter.only?.takeIf { id -> filter.bots.any { it.id == id } }
    val busy = when (tab) {
        TasksTab.Scheduled -> (routines as? Loadable.Ready)?.value.orEmpty().map { it.botId }
        TasksTab.Done -> (state as? Loadable.Ready)?.value.orEmpty().filter { it.state == TaskState.Done }.mapNotNull { it.botId }
        TasksTab.Open -> (state as? Loadable.Ready)?.value.orEmpty().filter { it.state != TaskState.Done }.mapNotNull { it.botId }
    }.distinct()
    ScreenScaffold(
        title = "Tasks",
        onBack = actions.onBack,
        actions = { if (tab == TasksTab.Scheduled) IconBtn(AppIcons.Plus, "New schedule", enabled = routineActions.canCreate, onClick = routineActions.onCreate) },
    ) {
        Column(Modifier.fillMaxSize().imePadding()) {
            Row(Modifier.padding(horizontal = S.lg, vertical = S.sm), horizontalArrangement = Arrangement.spacedBy(S.sm)) {
                for (option in TasksTab.entries) Chip(option.label, selected = tab == option, onClick = { onTabChange(option) })
            }
            if (only != null || busy.size > 1) BotFilterRow(filter.bots.filter { it.id == only || it.id in busy }, only, filter.onPick)
            Box(Modifier.weight(1f)) {
                when (tab) {
                    TasksTab.Scheduled -> ScheduledList(routines.map { list -> list.filter { only == null || it.botId == only } }, routineActions)
                    TasksTab.Done -> LoadableContent(state, actions.onRetry) { tasks -> DoneList(tasks.filter { it.state == TaskState.Done && (only == null || it.botId == only) }, actions) }
                    TasksTab.Open -> LoadableContent(state, actions.onRetry) { tasks -> OpenList(tasks.filter { only == null || it.botId == only }, waits, actions) }
                }
            }
            if (tab == TasksTab.Open) HandOverBox(draft, botName, actions)
        }
    }
}

@Composable
private fun BotFilterRow(bots: List<BotListEntry>, only: String?, onPick: (String?) -> Unit) {
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(start = S.lg, end = S.lg, bottom = S.sm).semantics { contentDescription = "Show one bot" },
        horizontalArrangement = Arrangement.spacedBy(S.sm),
    ) {
        Chip("All bots", selected = only == null, onClick = { onPick(null) })
        for (bot in bots) Chip(bot.name, selected = only == bot.id, onClick = { onPick(bot.id) })
    }
}

@Composable
private fun DoneList(done: List<OwnerTask>, actions: TaskListActions) {
    if (done.isEmpty()) {
        EmptyState("Nothing done yet", icon = AppIcons.Tasks)
        return
    }
    LazyColumn(contentPadding = PaddingValues(horizontal = S.lg), modifier = Modifier.fillMaxSize()) {
        items(done, key = { it.id }) { task ->
            Column(Modifier.animateItem()) {
                TaskRow(task, actions)
                HairlineDivider()
            }
        }
    }
}

@Composable
private fun OpenList(tasks: List<OwnerTask>, waits: Map<String, List<TaskWait>>, actions: TaskListActions) {
    val sections = taskSections(tasks)
    if (sections.isEmpty()) {
        EmptyState("All clear", icon = AppIcons.Tasks, body = "Hand something over below.")
        return
    }
    LazyColumn(contentPadding = PaddingValues(horizontal = S.lg, vertical = S.xs), modifier = Modifier.fillMaxSize()) {
        for (section in sections) {
            item(key = "section-${section.state}") { SectionLabel("${section.label}  ${section.tasks.size}", Modifier.animateItem().padding(top = S.md)) }
            items(section.tasks, key = { it.id }) { task ->
                Column(Modifier.animateItem()) {
                    TaskRow(task, actions)
                    if (task.state == TaskState.Suggested) SuggestionButtons(task, actions)
                    if (task.state == TaskState.Review && task.closeProposed) {
                        PrimaryButton("Close", onClick = { actions.onToggle(task) }, loading = toggleKey(task) in actions.pending, modifier = Modifier.padding(start = TaskTextIndent, bottom = S.sm))
                    }
                    for (wait in waits[task.id].orEmpty()) {
                        Box(Modifier.padding(start = TaskTextIndent, bottom = S.sm)) { WaitCard(task, wait, actions) }
                    }
                    HairlineDivider()
                }
            }
        }
    }
}

private val TaskTextIndent: Dp
    @Composable @ReadOnlyComposable
    get() = Dims.icon + S.md

@Composable
private fun SuggestionButtons(task: OwnerTask, actions: TaskListActions) {
    val starting = startKey(task) in actions.pending
    val dismissing = dismissKey(task) in actions.pending
    val free = !starting && !dismissing
    Row(
        Modifier.padding(start = TaskTextIndent, bottom = S.md),
        horizontalArrangement = Arrangement.spacedBy(S.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PrimaryButton("Start", onClick = { actions.onStart(task) }, loading = starting, enabled = free)
        SecondaryButton("Dismiss", onClick = { actions.onDismiss(task, null) }, loading = dismissing, enabled = free)
        IconBtn(
            AppIcons.ChevronDown,
            label = "Dismiss with a reason",
            onClick = { actions.onDismissWithReason(task) },
            enabled = free,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun WaitCard(task: OwnerTask, wait: TaskWait, actions: TaskListActions) {
    val bot = task.botName ?: "The bot"
    when (wait) {
        is TaskWait.Approval -> OwnerApprovalCard(bot, actions.labels, wait.tool, wait.preview, actions.settling[wait.taskId]) { actions.onDecide(task, wait.taskId, it) }
        is TaskWait.Question -> OwnerQuestionsCard(bot, wait.taskId, wait.questions, actions.settling[wait.taskId]) { actions.onAnswer(task, wait.taskId, it) }
        is TaskWait.Unknown -> UnknownWaitLine()
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HandOverBox(draft: TaskDraft, botName: String?, actions: TaskListActions) {
    val shape = RoundedCornerShape(Dims.composerRadius)
    val canSubmit = draft.text.isNotBlank()
    val sending = HAND_OVER in actions.pending || ADD_OWN in actions.pending
    val style = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurface)
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = S.md, vertical = S.sm)
            .navigationBarsPadding()
            .clip(shape)
            .background(MaterialTheme.colorScheme.surfaceContainerLow)
            .border(Dims.hairline, MaterialTheme.colorScheme.outlineVariant, shape)
            .padding(start = S.md, end = S.sm, top = S.md, bottom = S.sm),
        verticalArrangement = Arrangement.spacedBy(S.sm),
    ) {
        BasicTextField(
            value = draft.text,
            onValueChange = { actions.onDraftChange(draft.copy(text = it)) },
            textStyle = style,
            maxLines = 4,
            cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            modifier = Modifier.fillMaxWidth().padding(horizontal = S.xs),
            decorationBox = { inner ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (draft.text.isEmpty()) {
                        Text("What do you want done?", style = style, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    inner()
                }
            },
        )
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(S.xs),
            verticalAlignment = Alignment.Bottom,
        ) {
            Box(Modifier.weight(1f)) {
                FlowRow(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(S.xs),
                    verticalArrangement = Arrangement.spacedBy(S.xs),
                ) {
                    ComposerPill(
                        label = botName ?: "Auto",
                        selected = botName != null,
                        onClick = actions.onPickBot,
                    )
                    ComposerPill(
                        label = "Watch",
                        selected = draft.watch,
                        onClick = { actions.onDraftChange(draft.copy(watch = !draft.watch)) },
                    )
                    ComposerPill(
                        label = "To-do",
                        selected = false,
                        enabled = canSubmit && !draft.watch && !sending,
                        onClick = actions.onAddOwn,
                    )
                }
            }
            IconBtn(
                icon = AppIcons.ArrowUp,
                label = if (draft.watch) "Watch" else "Hand over",
                onClick = actions.onHandOver,
                enabled = canSubmit,
                loading = sending,
                tint = MaterialTheme.colorScheme.onPrimary,
                background = MaterialTheme.colorScheme.primary,
                iconSize = Dims.iconSmall,
                modifier = Modifier.size(Dims.sendButton),
            )
        }
    }
}

@Composable
private fun ComposerPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    enabled: Boolean = true,
    trailingIcon: androidx.compose.ui.graphics.vector.ImageVector? = null,
) {
    val bg = if (selected) MaterialTheme.colorScheme.surfaceContainerHigh else Color.Transparent
    val fg = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier
            .width(IntrinsicSize.Max)
            .clip(RoundedCornerShape(Dims.fieldRadius))
            .background(bg)
            .border(Dims.hairline, if (selected) bg else MaterialTheme.colorScheme.outline, RoundedCornerShape(Dims.fieldRadius))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = S.sm, vertical = S.xs)
            .alpha(if (enabled) 1f else DISABLED_ALPHA),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            label,
            style = MaterialTheme.typography.labelLarge,
            color = fg,
            maxLines = 1,
        )
        if (trailingIcon != null) {
            Spacer(Modifier.width(S.xxs))
            AppIcon(trailingIcon, null, tint = fg, size = Dims.iconSmall)
        }
    }
}

@Composable
private fun TaskRow(task: OwnerTask, actions: TaskListActions) {
    val done = task.status == "done"
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = { actions.onOpen(task) }).padding(vertical = S.md),
        horizontalArrangement = Arrangement.spacedBy(S.md),
        verticalAlignment = Alignment.Top,
    ) {
        if (task.botId != null && !done) {
            Box(Modifier.height(firstLineHeight()).width(Dims.icon), contentAlignment = Alignment.Center) {
                StatusDot(
                    when (task.state) {
                        TaskState.NeedsYou -> Accents.warning
                        TaskState.Working -> Accents.info
                        TaskState.Review -> Accents.success
                        TaskState.Waiting, TaskState.Suggested, TaskState.Todo, TaskState.Done, TaskState.Unknown -> MaterialTheme.colorScheme.outline
                    },
                )
            }
        } else if (toggleKey(task) in actions.pending) {
            Box(Modifier.height(firstLineHeight()).width(Dims.icon), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(Modifier.size(Dims.iconSmall), color = MaterialTheme.colorScheme.onSurfaceVariant, strokeWidth = Dims.stroke)
            }
        } else {
            Box(
                Modifier
                    .padding(top = (firstLineHeight() - Dims.icon) / 2)
                    .size(Dims.icon)
                    .clip(CircleShape)
                    .background(if (done) MaterialTheme.colorScheme.onSurfaceVariant else Color.Transparent)
                    .border(Dims.stroke, if (done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.outline, CircleShape)
                    .toggleable(value = done, role = Role.Checkbox, onValueChange = { actions.onToggle(task) })
                    .semantics { contentDescription = "Done" },
                contentAlignment = Alignment.Center,
            ) {
                if (done) AppIcon(AppIcons.Check, null, tint = MaterialTheme.colorScheme.background, size = Dims.iconSmall)
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(S.xxs)) {
            Text(
                task.title,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = if (!done && task.state == TaskState.NeedsYou) FontWeight.Medium else FontWeight.Normal,
                textDecoration = if (done) TextDecoration.LineThrough else null,
                color = if (done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
            )
            val details = listOfNotNull(
                task.priority.takeIf { !done && (it == "high" || it == "urgent") }?.replaceFirstChar { it.uppercase() },
                taskLine(task).takeIf { it.isNotBlank() },
            )
            if (details.isNotEmpty()) {
                Text(details.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        if (task.botName != null) {
            Box(Modifier.height(firstLineHeight()), contentAlignment = Alignment.CenterStart) {
                Text(task.botName, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            }
        }
    }
}

@Composable
@ReadOnlyComposable
private fun firstLineHeight(): Dp = with(LocalDensity.current) { MaterialTheme.typography.bodyMedium.lineHeight.toDp() }

package groot.mobile.feature.manage

import android.content.ClipData
import android.content.ClipboardManager
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.OwnerChoice
import groot.mobile.data.attempt
import groot.mobile.data.api.BotListEntry
import groot.mobile.data.api.OwnerAnswer
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.TaskMessage
import groot.mobile.data.api.TaskOrigin
import groot.mobile.data.api.TaskPhase
import groot.mobile.data.api.TaskThread
import groot.mobile.data.api.TaskWait
import groot.mobile.data.api.WatchHookStatus
import groot.mobile.data.api.WatchPrompt
import groot.mobile.data.api.CodeHandoff
import groot.mobile.data.chat.ToolLabels
import groot.mobile.data.chat.toolLabel
import groot.mobile.data.tasks.deleteTaskText
import groot.mobile.data.tasks.handoffStatusLabel
import groot.mobile.data.tasks.originLine
import groot.mobile.data.tasks.replyHint
import groot.mobile.data.tasks.taskLine
import groot.mobile.feature.chat.OwnerApprovalCard
import groot.mobile.feature.chat.OwnerQuestionsCard
import groot.mobile.feature.chat.UnknownWaitLine
import groot.mobile.feature.chat.openLink
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.brand.Dims
import groot.mobile.ui.components.ConfirmDialog
import groot.mobile.ui.components.dateTime
import groot.mobile.ui.components.EmptyState
import groot.mobile.ui.components.IconBtn
import groot.mobile.ui.components.Loadable
import groot.mobile.ui.components.LoadableContent
import groot.mobile.ui.components.Markdown
import groot.mobile.ui.components.MenuRow
import groot.mobile.ui.components.PrimaryButton
import groot.mobile.ui.components.ScreenScaffold
import groot.mobile.ui.components.SectionLabel
import groot.mobile.ui.components.Sheet
import groot.mobile.ui.components.rememberResource
import kotlinx.coroutines.delay

private const val BUSY_POLL_MS = 3_000L
private const val REPLY = "reply"
private const val MARK = "mark"
private const val READ_HOOK = "read-hook"
private const val MAKE_HOOK = "make-hook"
private const val MOVE = "move"
private const val DELETE = "delete"

data class TaskPage(val task: OwnerTask?, val thread: TaskThread)

data class TaskPageActions(
    val onReply: (text: String, sent: () -> Unit) -> Unit,
    val onDecide: (Int, Boolean) -> Unit,
    val onAnswer: (Int, List<OwnerAnswer>?) -> Unit,
    val onDone: (Boolean) -> Unit,
    val onMenu: () -> Unit,
    val onOpenLink: (String) -> Unit,
    val onRetry: () -> Unit,
    val onBack: () -> Unit,
    val settling: Map<Int, OwnerChoice> = emptyMap(),
    val labels: ToolLabels = ToolLabels(),
    val pending: Set<String> = emptySet(),
)

@Composable
fun TaskRoute(container: AppContainer, taskId: String, onBack: () -> Unit) {
    val resource = rememberResource("task-$taskId") {
        val task = container.api.tasks().firstOrNull { it.id == taskId }
        val thread = if (task?.botId == null) null else container.api.taskThread(taskId)
        TaskPage(task, thread ?: TaskThread(emptyList(), emptyList(), busy = false))
    }
    val bots by container.bots.state.collectAsStateWithLifecycle()
    val state by resource.state.collectAsStateWithLifecycle()
    val settling by container.decisions.settling.collectAsStateWithLifecycle()
    val pending by resource.pending.collectAsStateWithLifecycle()
    LaunchedEffect(bots.tasksVersion) { resource.refresh() }
    var menu by remember { mutableStateOf(false) }
    var moving by remember { mutableStateOf(false) }
    var hook by remember { mutableStateOf<WatchHookStatus?>(null) }
    var hookUrl by remember { mutableStateOf<String?>(null) }
    val context = LocalContext.current
    val page = (state as? Loadable.Ready)?.value
    val busy = page?.thread?.busy == true || (page?.task?.phase == TaskPhase.Running && page.task.ask == null)
    val unread = page?.task?.unread == true
    LaunchedEffect(unread) {
        if (unread) attempt { container.api.markTaskSeen(taskId) }
    }
    LaunchedEffect(busy) {
        while (busy) {
            delay(BUSY_POLL_MS)
            resource.refresh()
        }
    }
    TaskScreen(
        state = state,
        actions = TaskPageActions(
            onReply = { text, sent -> resource.act(REPLY, "Could not send your reply.", done = sent) { container.api.replyToTask(taskId, text) } },
            onDecide = { waitId, approved ->
                container.decisions.settle(waitId, if (approved) OwnerChoice.Approve else OwnerChoice.Deny, "Could not send your decision.", settled = resource::refresh) {
                    container.api.decideTaskApproval(taskId, waitId, approved)
                }
            },
            onAnswer = { waitId, answers ->
                container.decisions.settle(waitId, if (answers == null) OwnerChoice.Dismiss else OwnerChoice.Answer, "Could not send your answer.", settled = resource::refresh) {
                    container.api.answerTaskQuestions(taskId, waitId, answers)
                }
            },
            onDone = { done ->
                resource.act(MARK, "Could not update the task.", done = { if (done) onBack() }) {
                    container.api.updateTask(taskId, status = if (done) "done" else "in_progress")
                }
            },
            onMenu = { menu = true },
            onOpenLink = { openLink(context, container.session.serverUrl, it) },
            onRetry = resource::retry,
            onBack = onBack,
            settling = settling,
            labels = bots.labels,
            pending = pending,
        ),
    )
    val task = page?.task
    if (menu && task != null) {
        TaskMenuSheet(
            task = task,
            canMove = bots.bots.any { it.id != task.botId },
            isWatch = task.origin == TaskOrigin.Watch,
            onHook = {
                hookUrl = null
                resource.act(READ_HOOK, "Could not read the webhook URL.", done = { menu = false }) { hook = container.api.watchHook(taskId) }
            },
            onMove = {
                menu = false
                moving = true
            },
            onDelete = {
                menu = false
                resource.act(DELETE, "Could not delete the task.", done = onBack) { container.api.deleteTask(taskId) }
            },
            onDismiss = { menu = false },
            busy = READ_HOOK in pending || DELETE in pending,
        )
    }
    hook?.let { status ->
        WatchHookSheet(
            status = status,
            url = hookUrl,
            making = MAKE_HOOK in pending,
            onMake = {
                resource.act(MAKE_HOOK, "Could not make a webhook URL.") {
                    val made = container.api.makeWatchHook(taskId)
                    hookUrl = made.url
                    hook = WatchHookStatus(exists = true, madeAt = made.madeAt)
                }
            },
            onCopy = { url ->
                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Tiny Agents", url))
                container.notices.show("Copied the webhook URL")
            },
            onDismiss = {
                hook = null
                hookUrl = null
            },
        )
    }
    if (moving && task != null) {
        MoveSheet(
            bots = bots.bots.filter { it.id != task.botId },
            onPick = { botId ->
                moving = false
                resource.act(MOVE, "Could not move the task.") {
                    container.api.moveTask(taskId, botId)
                    container.notices.show("Moved to ${bots.bot(botId)?.name ?: "the other bot"}")
                }
            },
            onDismiss = { moving = false },
        )
    }
}

@Composable
internal fun TaskMenuSheet(
    task: OwnerTask,
    canMove: Boolean,
    isWatch: Boolean,
    onMove: () -> Unit,
    onHook: () -> Unit,
    onDelete: () -> Unit,
    onDismiss: () -> Unit,
    busy: Boolean = false,
) {
    var confirmDelete by remember { mutableStateOf(false) }
    if (confirmDelete) {
        ConfirmDeleteTask(task, onConfirm = onDelete, onDismiss = onDismiss)
        return
    }
    Sheet(onDismiss = onDismiss, title = "Task") {
        if (canMove) MenuRow(AppIcons.Share, "Move to another bot", onClick = onMove, enabled = !busy, summary = "It starts over, knowing what was done")
        if (isWatch) MenuRow(AppIcons.Share, "Webhook URL", onClick = onHook, enabled = !busy, summary = "Make it look at once when something happens")
        MenuRow(AppIcons.Trash, "Delete task", onClick = { confirmDelete = true }, enabled = !busy, destructive = true)
    }
}

internal fun watchHookLine(status: WatchHookStatus): String = when {
    !status.exists -> "This watch has no webhook URL yet."
    status.madeAt != null -> "This watch has a webhook URL, made ${dateTime(status.madeAt)}."
    else -> "This watch has a webhook URL."
}

@Composable
internal fun WatchHookSheet(
    status: WatchHookStatus,
    url: String?,
    making: Boolean,
    onMake: () -> Unit,
    onCopy: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    Sheet(onDismiss = onDismiss, title = "Webhook URL") {
        Text(
            "Anything that POSTs to this URL makes the bot look again at once, at most once a minute.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (url != null) {
            Text("Copy it now: it is shown only once.", style = MaterialTheme.typography.bodyMedium)
            SelectionContainer {
                Text(url, style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace)
            }
            var copied by remember(url) { mutableStateOf(false) }
            PrimaryButton(if (copied) "Copied" else "Copy", icon = if (copied) AppIcons.Check else AppIcons.Copy, onClick = {
                onCopy(url)
                copied = true
            })
        } else {
            Text(watchHookLine(status), style = MaterialTheme.typography.bodyMedium)
            if (status.exists) {
                Text(
                    "It is shown only when it is made. Making a new URL stops the old one.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            PrimaryButton(if (status.exists) "Make a new URL" else "Make a URL", onClick = onMake, loading = making)
        }
    }
}

@Composable
internal fun ConfirmDeleteTask(task: OwnerTask, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    ConfirmDialog(
        title = "Delete \"${task.title}\"?",
        text = deleteTaskText(task),
        confirmLabel = "Delete",
        destructive = true,
        onConfirm = onConfirm,
        onDismiss = onDismiss,
    )
}

@Composable
private fun MoveSheet(bots: List<BotListEntry>, onPick: (String) -> Unit, onDismiss: () -> Unit) {
    BotPickerSheet(title = "Move to", bots = bots, auto = null, onPick = { id -> if (id != null) onPick(id) }, onDismiss = onDismiss)
}

@Composable
fun TaskScreen(state: Loadable<TaskPage>, actions: TaskPageActions) {
    val task = (state as? Loadable.Ready)?.value?.task
    ScreenScaffold(
        title = task?.title ?: "Task",
        onBack = actions.onBack,
        subtitle = task?.let { listOfNotNull(it.botName, originLine(it)).joinToString(" · ") },
        wrapActions = true,
        actions = {
            if (task != null) {
                val done = task.status == "done"
                IconBtn(if (done) AppIcons.Refresh else AppIcons.Check, if (done) "Reopen" else "Mark done", { actions.onDone(!done) }, loading = MARK in actions.pending)
                IconBtn(AppIcons.More, "More", actions.onMenu)
            }
        },
    ) {
        LoadableContent(state, actions.onRetry) { page ->
            if (page.task == null) {
                EmptyState("This task is gone", icon = AppIcons.Tasks, body = "It was deleted, or the link is wrong.")
            } else {
                TaskBody(page.task, page.thread, actions)
            }
        }
    }
}

@Composable
private fun TaskBody(task: OwnerTask, thread: TaskThread, actions: TaskPageActions) {
    var reply by rememberSaveable(task.id) { mutableStateOf("") }
    val bot = task.botName ?: "The bot"
    val list = rememberLazyListState()
    val count = 1 + (if (task.code.isEmpty()) 0 else 1 + task.code.size) + thread.messages.size + thread.waits.size
    var shown by rememberSaveable(task.id) { mutableIntStateOf(0) }
    LaunchedEffect(count) {
        val last = list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0
        if (shown == 0) list.scrollToItem(count - 1) else if (count > shown && last >= shown - 1) list.animateScrollToItem(count - 1)
        shown = count
    }
    Column(Modifier.fillMaxSize().imePadding()) {
        LazyColumn(
            state = list,
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = S.lg, vertical = S.lg),
            verticalArrangement = Arrangement.spacedBy(S.md),
        ) {
            item(key = "state") { StateLine(task, thread.busy) }
            if (task.code.isNotEmpty()) {
                item(key = "code-label") { SectionLabel("T3 Code") }
                items(task.code, key = { "code-${it.id}" }) { handoff -> HandoffRow(handoff, actions.onOpenLink) }
            }
            items(thread.messages, key = { "message-${it.id}" }) { message -> MessageRow(message, actions.labels) }
            items(thread.waits, key = { "wait-${it.taskId}" }) { wait ->
                when (wait) {
                    is TaskWait.Approval -> OwnerApprovalCard(bot, actions.labels, wait.tool, wait.preview, actions.settling[wait.taskId]) { actions.onDecide(wait.taskId, it) }
                    is TaskWait.Question -> OwnerQuestionsCard(bot, wait.taskId, wait.questions, actions.settling[wait.taskId]) { actions.onAnswer(wait.taskId, it) }
                    is TaskWait.Unknown -> UnknownWaitLine()
                }
            }
        }
        TaskReplyComposer(
            value = reply,
            onValueChange = { reply = it },
            placeholder = replyHint(task),
            sending = REPLY in actions.pending,
            onSend = {
                val typed = reply
                actions.onReply(typed.trim()) { if (reply == typed) reply = "" }
            },
        )
    }
}

@Composable
internal fun HandoffRow(handoff: CodeHandoff, onOpenLink: (String) -> Unit) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(S.xs)) {
        Text(handoff.title, style = MaterialTheme.typography.bodyLarge)
        Text(
            listOfNotNull(handoffStatusLabel(handoff.status), handoff.repo).joinToString(" · "),
            style = MaterialTheme.typography.labelMedium,
            color = muted,
        )
        if (handoff.status == "needs_user" && handoff.question != null) Text(handoff.question, style = MaterialTheme.typography.bodyMedium)
        if (handoff.summary != null) Text(handoff.summary, style = MaterialTheme.typography.bodySmall, color = muted)
        for (thread in handoff.threads) {
            SelectionContainer { Text(thread.link, style = MaterialTheme.typography.bodySmall, color = muted) }
        }
        for (pull in handoff.pullRequests) {
            Text(
                pull.url,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.clickable(role = Role.Button, onClickLabel = "Open the pull request") { onOpenLink(pull.url) },
            )
        }
    }
}

@Composable
private fun TaskReplyComposer(value: String, onValueChange: (String) -> Unit, placeholder: String, sending: Boolean, onSend: () -> Unit) {
    val shape = RoundedCornerShape(Dims.composerRadius)
    val canSend = value.isNotBlank()
    val style = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurface)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = S.md, vertical = S.sm)
            .navigationBarsPadding()
            .clip(shape)
            .background(MaterialTheme.colorScheme.surfaceContainerLow)
            .border(Dims.hairline, MaterialTheme.colorScheme.outlineVariant, shape)
            .defaultMinSize(minHeight = Dims.composerMinHeight)
            .padding(start = S.md, end = S.sm, top = S.xs, bottom = S.xs),
        horizontalArrangement = Arrangement.spacedBy(S.sm),
        verticalAlignment = Alignment.Bottom,
    ) {
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            textStyle = style,
            maxLines = 4,
            cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            modifier = Modifier.weight(1f).padding(vertical = S.sm),
            decorationBox = { inner ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (value.isEmpty()) {
                        Text(placeholder, style = style, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    inner()
                }
            },
        )
        IconBtn(
            icon = AppIcons.ArrowUp,
            label = "Send",
            onClick = onSend,
            enabled = canSend,
            loading = sending,
            tint = MaterialTheme.colorScheme.onPrimary,
            background = MaterialTheme.colorScheme.primary,
            iconSize = Dims.iconSmall,
            modifier = Modifier.padding(bottom = S.xs).size(Dims.sendButton),
        )
    }
}

@Composable
private fun StateLine(task: OwnerTask, busy: Boolean) {
    val line = taskLine(task).ifBlank { if (busy) "Working" else "" }
    if (line.isBlank()) return
    Text(line, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
internal fun WatchPromptLine(watch: WatchPrompt) {
    var open by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(S.xs)) {
        Text(
            if (watch.kind == "hook") "Watch check · a webhook arrived" else "Watch check",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        val body = watch.body
        if (watch.kind == "hook" && !body.isNullOrBlank()) {
            Text(
                if (open) "Hide what it sent" else "What it sent",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.clickable { open = !open },
            )
            if (open) {
                Text(
                    body,
                    style = MaterialTheme.typography.bodySmall,
                    fontFamily = FontFamily.Monospace,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(Dims.cardRadius))
                        .background(MaterialTheme.colorScheme.surfaceContainerLow)
                        .padding(S.sm),
                )
            }
        }
    }
}

@Composable
private fun MessageRow(message: TaskMessage, labels: ToolLabels) {
    message.watch?.let {
        WatchPromptLine(it)
        return
    }
    val text = message.text.ifBlank { if (message.failed) "The reply failed." else "" }
    if (message.fromOwner) {
        if (text.isBlank()) return
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
            Box(
                Modifier
                    .widthIn(max = Dims.bubbleMaxWidth)
                    .clip(RoundedCornerShape(Dims.bubbleRadius))
                    .background(MaterialTheme.colorScheme.surfaceContainer)
                    .padding(horizontal = S.md, vertical = S.sm),
            ) {
                Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
            }
        }
        return
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(S.xs)) {
        if (message.tools.isNotEmpty()) {
            Text(
                message.tools.distinct().joinToString(", ") { labels.done[it] ?: "Used ${toolLabel(labels, it)}" },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (text.isNotBlank()) {
            Markdown(text, color = if (message.failed) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
        }
    }
}

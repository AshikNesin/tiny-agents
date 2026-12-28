package groot.mobile.data.tasks

import groot.mobile.data.api.AskKind
import groot.mobile.data.api.OutsideAsk
import groot.mobile.data.api.OutsideAskKind
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.TaskAsk
import groot.mobile.data.api.TaskHome
import groot.mobile.data.api.TaskOrigin
import groot.mobile.data.api.TaskPhase
import groot.mobile.data.api.UNKNOWN_STATE
import groot.mobile.data.api.taskAskKey
import groot.mobile.ui.components.plural
import java.time.Instant
import java.time.ZoneId

fun taskPhaseLabel(phase: TaskPhase): String = when (phase) {
    TaskPhase.Todo -> "To do"
    TaskPhase.Running -> "Working"
    TaskPhase.Waiting -> "Waiting"
    TaskPhase.Reported -> "Reported"
    TaskPhase.Stopped -> "Stopped"
    TaskPhase.Failed -> "Went wrong"
    TaskPhase.Done -> "Done"
    TaskPhase.Unknown -> UNKNOWN_STATE
}

fun askLabel(kind: AskKind): String = when (kind) {
    AskKind.Approve -> "Needs your approval"
    AskKind.Answer -> "Needs your answer"
    AskKind.Fix -> "Needs a fix"
    AskKind.SignIn -> "Needs you to sign in"
    AskKind.Due -> "Due"
    AskKind.Unknown -> UNKNOWN_STATE
}

sealed interface AskItem {
    val key: String
    val ask: TaskAsk
    val snoozedUntil: Long?

    data class Task(val task: OwnerTask, override val ask: TaskAsk) : AskItem {
        override val key: String get() = taskAskKey(task.id)
        override val snoozedUntil: Long? get() = task.snoozedUntil
    }

    data class Outside(val outside: OutsideAsk) : AskItem {
        override val key: String get() = outside.key
        override val ask: TaskAsk get() = outside.ask
        override val snoozedUntil: Long? get() = outside.snoozedUntil
    }
}

data class HomeLists(
    val queue: List<AskItem> = emptyList(),
    val later: List<AskItem> = emptyList(),
    val updates: List<OwnerTask> = emptyList(),
    val running: List<OwnerTask> = emptyList(),
    val ideas: List<OwnerTask> = emptyList(),
    val done: List<OwnerTask> = emptyList(),
    val todos: List<OwnerTask> = emptyList(),
)

fun isIdea(task: OwnerTask): Boolean = task.origin == TaskOrigin.Suggestion && task.phase == TaskPhase.Todo

private fun isTodo(task: OwnerTask): Boolean = task.phase == TaskPhase.Todo && (task.botId == null || task.origin == TaskOrigin.Bot)

private fun AskItem.botId(): String? = when (this) {
    is AskItem.Task -> task.botId
    is AskItem.Outside -> outside.bot?.id
}

private val newest = compareByDescending<OwnerTask> { it.updatedAt }

private val dueFirst = Comparator<OwnerTask> { a, b ->
    val dueA = a.dueAt
    val dueB = b.dueAt
    when {
        dueA != null && dueB != null -> dueA.compareTo(dueB)
        dueA != null -> -1
        dueB != null -> 1
        else -> newest.compare(a, b)
    }
}

private fun isRunning(task: OwnerTask): Boolean = when (task.phase) {
    TaskPhase.Running, TaskPhase.Waiting, TaskPhase.Stopped, TaskPhase.Failed, TaskPhase.Unknown -> true
    TaskPhase.Todo -> !isIdea(task) && !isTodo(task)
    TaskPhase.Reported, TaskPhase.Done -> false
}

fun homeLists(home: TaskHome, onlyBot: String? = null): HomeLists {
    fun mine(bot: String?) = onlyBot == null || bot == onlyBot
    val items = (home.tasks.mapNotNull { task -> task.ask?.let { AskItem.Task(task, it) } } + home.asks.map(AskItem::Outside))
        .filter { mine(it.botId()) }
    val asked = items.filterIsInstance<AskItem.Task>().map { it.task.id }.toSet()
    val tasks = home.tasks.filter { mine(it.botId) }
    val open = tasks.filter { it.phase != TaskPhase.Done && it.id !in asked }
    return HomeLists(
        queue = items.filter { it.snoozedUntil == null }.sortedBy { it.ask.since },
        later = items.filter { it.snoozedUntil != null }.sortedBy { it.snoozedUntil },
        updates = open.filter { it.unread || it.phase == TaskPhase.Reported }.sortedWith(compareByDescending<OwnerTask> { it.unread }.then(newest)),
        running = open.filter { !it.unread && isRunning(it) }.sortedWith(newest),
        ideas = open.filter(::isIdea).sortedWith(newest),
        done = tasks.filter { it.phase == TaskPhase.Done }.sortedByDescending { it.completedAt ?: 0L },
        todos = tasks.filter(::isTodo).sortedWith(dueFirst),
    )
}

fun needsYouCount(home: TaskHome, lists: HomeLists, onlyBot: String?): Int = if (onlyBot == null) home.needsYou else lists.queue.size

fun nextWake(home: TaskHome, now: Long): Long? =
    (home.tasks.mapNotNull { it.snoozedUntil } + home.asks.mapNotNull { it.snoozedUntil }).minOrNull()?.let { maxOf(it - now, 0L) }

fun quietLine(running: Int, fresh: Int): String {
    val parts = listOfNotNull(running.takeIf { it > 0 }?.let { "$it running" }, fresh.takeIf { it > 0 }?.let { plural(it, "new update") })
    return if (parts.isEmpty()) "Every loop is closed. Hand something over below." else "${parts.joinToString(" · ")}. A card shows here when only you can move something on."
}

private fun firstLine(text: String): String = text.lineSequence().firstOrNull { it.isNotBlank() }?.trim().orEmpty()

fun taskLine(task: OwnerTask): String {
    val bot = task.botName ?: "A bot"
    task.ask?.let { return it.summary }
    return when (task.phase) {
        TaskPhase.Reported, TaskPhase.Done -> firstLine(task.result ?: task.description)
        TaskPhase.Running -> task.code.firstOrNull { it.status == "running" || it.status == "starting" }?.let { "T3 Code: ${it.title}" } ?: "$bot is working on it"
        TaskPhase.Waiting -> when {
            task.origin == TaskOrigin.Watch -> firstLine(task.result.orEmpty()).ifEmpty { "Watching" }
            task.code.any { it.status == "unsent" } -> "Waiting for T3 Code to answer again"
            else -> "Waiting on ${task.waitingFor ?: "someone"}"
        }
        TaskPhase.Stopped -> task.result?.takeIf { it.isNotEmpty() }?.let { "Stopped · ${firstLine(it)}" } ?: "Stopped. Reply to carry on."
        TaskPhase.Failed -> firstLine(task.trouble.orEmpty())
        TaskPhase.Todo -> if (isIdea(task)) task.description.ifEmpty { "Suggested by $bot" } else firstLine(task.description)
        TaskPhase.Unknown -> UNKNOWN_STATE
    }
}

fun originLine(task: OwnerTask): String = when (task.origin) {
    TaskOrigin.Suggestion -> "Suggested by ${task.botName ?: "a bot"}"
    TaskOrigin.Watch -> "A watch you set"
    TaskOrigin.Bot -> "Added by ${task.botName ?: "a bot"}"
    TaskOrigin.Schedule -> "Started by a schedule"
    TaskOrigin.You -> "Started by you"
    TaskOrigin.Unknown -> "Unknown origin, update the app"
}

fun itemTitle(item: AskItem): String = when (item) {
    is AskItem.Task -> item.task.title
    is AskItem.Outside -> item.outside.title
}

fun itemWho(item: AskItem): String = when (item) {
    is AskItem.Task -> item.task.botName ?: "You"
    is AskItem.Outside -> when (item.outside.kind) {
        OutsideAskKind.SignIn -> "Settings"
        OutsideAskKind.Chat, OutsideAskKind.Handoff, OutsideAskKind.Unknown -> item.outside.bot?.name.orEmpty()
    }
}

fun outsideLink(outside: OutsideAsk): String? = when (outside.kind) {
    OutsideAskKind.Chat -> outside.bot?.let { "/chats/${it.id}" }
    OutsideAskKind.SignIn -> "/settings/mcp"
    OutsideAskKind.Handoff, OutsideAskKind.Unknown -> null
}

data class SnoozeChoice(val label: String, val until: Long)

private const val EVENING_CUTOFF_HOUR = 17
private const val EVENING_HOUR = 18
private const val MORNING_HOUR = 9
private const val DAYS_IN_WEEK = 7

fun snoozeChoices(now: Long, zone: ZoneId = ZoneId.systemDefault()): List<SnoozeChoice> {
    val from = Instant.ofEpochMilli(now).atZone(zone)
    fun morning(days: Long) = from.toLocalDate().plusDays(days).atTime(MORNING_HOUR, 0).atZone(zone).toInstant().toEpochMilli()
    val weekday = from.dayOfWeek.value % DAYS_IN_WEEK
    val untilMonday = ((DAYS_IN_WEEK + 1 - weekday) % DAYS_IN_WEEK).let { if (it == 0) DAYS_IN_WEEK else it }
    return listOfNotNull(
        SnoozeChoice("In an hour", from.plusHours(1).toInstant().toEpochMilli()),
        SnoozeChoice("This evening", from.toLocalDate().atTime(EVENING_HOUR, 0).atZone(zone).toInstant().toEpochMilli())
            .takeIf { from.hour < EVENING_CUTOFF_HOUR },
        SnoozeChoice("Tomorrow", morning(1)),
        SnoozeChoice("Next week", morning(untilMonday.toLong())),
    )
}

private const val END_OF_DAY_HOUR = 23
private const val END_OF_DAY_MINUTE = 59

fun tomorrowDue(now: Long, zone: ZoneId = ZoneId.systemDefault()): Long =
    Instant.ofEpochMilli(now).atZone(zone).toLocalDate().plusDays(1).atTime(END_OF_DAY_HOUR, END_OF_DAY_MINUTE).atZone(zone).toInstant().toEpochMilli()

fun handedLine(botName: String?, routed: String): String {
    val bot = botName ?: "a bot"
    return when (routed) {
        "matched" -> "Handed to $bot, the closest match"
        "default" -> "Handed to $bot, your default bot"
        "usual" -> "Handed to $bot, who takes most of your work"
        else -> "Handed to $bot"
    }
}

fun deleteTaskText(task: OwnerTask): String =
    if (task.botId != null) "The task and its thread are deleted. Work it handed to T3 Code is kept." else "The task is permanently deleted."

val DISMISS_REASONS = listOf("Not relevant", "Already done", "Not now")

fun handoffStatusLabel(status: String): String = when (status) {
    "starting" -> "Sending"
    "unsent" -> "Not sent"
    "running" -> "Working"
    "needs_user" -> "Needs you"
    "done" -> "Done"
    "failed" -> "Failed"
    "stopping" -> "Stopping"
    "stopped" -> "Stopped"
    else -> status
}

fun replyHint(task: OwnerTask): String {
    val bot = task.botName ?: "the bot"
    return when {
        task.status == "done" -> "Reply to reopen it with $bot"
        task.conversationId == null && task.trouble != null -> "Tell $bot what to do about it"
        else -> "Reply on this task"
    }
}

data class AutonomyLevel(val key: String, val label: String, val hint: String)

val AUTONOMY_LEVELS = listOf(
    AutonomyLevel("ask", "Only when asked", "It never works without you asking."),
    AutonomyLevel("look", "Suggest", "It checks in a few times a day and suggests work. You press Start."),
    AutonomyLevel(
        "prepare",
        "Do the safe part",
        "It starts the work it suggests. In its tasks it reads, and makes changes that are easy to undo (files, drafts, branches) without asking. Anything others see or that is hard to undo waits for you.",
    ),
    AutonomyLevel(
        "act",
        "Do it, tell me",
        "In its tasks it also does what others see or is hard to undo (sending, running commands, posting) without asking, then reports. Deleting, new credentials and vault use still wait for you.",
    ),
)

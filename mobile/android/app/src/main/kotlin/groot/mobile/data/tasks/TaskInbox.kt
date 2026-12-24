package groot.mobile.data.tasks

import groot.mobile.data.api.CodeHandoff
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.TaskOrigin
import groot.mobile.data.api.TaskState
import groot.mobile.data.api.UNKNOWN_STATE
import groot.mobile.ui.components.plural

data class TaskSection(val state: TaskState, val label: String, val tasks: List<OwnerTask>)

fun taskStateLabel(state: TaskState): String = when (state) {
    TaskState.NeedsYou -> "Needs you"
    TaskState.Review -> "Ready for review"
    TaskState.Working -> "Working"
    TaskState.Waiting -> "Waiting"
    TaskState.Suggested -> "Suggested"
    TaskState.Todo -> "To do"
    TaskState.Done -> "Done"
    TaskState.Unknown -> UNKNOWN_STATE
}

fun taskSections(tasks: List<OwnerTask>): List<TaskSection> =
    TaskState.entries.filter { it != TaskState.Done }.mapNotNull { state ->
        tasks.filter { it.state == state }.takeIf { it.isNotEmpty() }?.let { TaskSection(state, taskStateLabel(state), it) }
    }

fun needsYouCount(tasks: List<OwnerTask>): Int = tasks.count { it.state == TaskState.NeedsYou }

private fun firstLine(text: String): String = text.lineSequence().firstOrNull { it.isNotBlank() }?.trim().orEmpty()

private fun handoffLine(handoffs: List<CodeHandoff>): String? {
    handoffs.firstOrNull { it.asksOwner }?.let { asking ->
        return firstLine(asking.question.orEmpty()).ifEmpty { "T3 Code needs you: ${asking.title}" }
    }
    return handoffs.firstOrNull { it.status == "unsent" }?.let { unsent ->
        firstLine(unsent.summary.orEmpty()).ifEmpty { "Not sent to T3 Code: ${unsent.title}" }
    }
}

fun taskLine(task: OwnerTask): String {
    val bot = task.botName ?: "A bot"
    return when (task.state) {
        TaskState.NeedsYou ->
            if (task.approvals + task.questions > 0) {
                listOfNotNull(
                    task.approvals.takeIf { it > 0 }?.let { plural(it, "approval") },
                    task.questions.takeIf { it > 0 }?.let { plural(it, "question") },
                ).joinToString(" and ") + " waiting for you"
            } else {
                task.trouble ?: handoffLine(task.code).orEmpty()
            }
        TaskState.Review, TaskState.Done -> firstLine(task.result ?: task.description)
        TaskState.Working -> task.code.firstOrNull { it.status == "running" || it.status == "starting" }?.let { "T3 Code: ${it.title}" } ?: "$bot is working on it"
        TaskState.Waiting -> "Waiting on ${task.waitingFor ?: "someone"}"
        TaskState.Suggested -> task.description.ifEmpty { "Suggested by $bot" }
        TaskState.Todo -> firstLine(task.description)
        TaskState.Unknown -> UNKNOWN_STATE
    }
}

fun originLine(task: OwnerTask): String = when (task.origin) {
    TaskOrigin.Suggestion -> "Suggested by ${task.botName ?: "a bot"}"
    TaskOrigin.Watch -> "A watch you set"
    TaskOrigin.Bot -> "Found by a watch"
    TaskOrigin.Schedule -> "Started by a schedule"
    TaskOrigin.You -> "Started by you"
    TaskOrigin.Unknown -> "Unknown origin, update the app"
}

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

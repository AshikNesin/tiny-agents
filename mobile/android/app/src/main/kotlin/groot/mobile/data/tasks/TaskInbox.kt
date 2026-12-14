package groot.mobile.data.tasks

import groot.mobile.data.api.OwnerTask

data class TaskSection(val state: String, val label: String, val tasks: List<OwnerTask>)

private val ORDER = listOf(
    "needs_you" to "Needs you",
    "review" to "Ready for review",
    "working" to "Working",
    "waiting" to "Waiting",
    "suggested" to "Suggested",
    "todo" to "To do",
)

fun taskSections(tasks: List<OwnerTask>): List<TaskSection> =
    ORDER.mapNotNull { (state, label) ->
        tasks.filter { it.state == state }.takeIf { it.isNotEmpty() }?.let { TaskSection(state, label, it) }
    }

fun needsYouCount(tasks: List<OwnerTask>): Int = tasks.count { it.state == "needs_you" }

private fun firstLine(text: String): String = text.trim().lineSequence().firstOrNull().orEmpty()

private fun plural(count: Int, word: String): String = "$count $word${if (count == 1) "" else "s"}"

fun taskLine(task: OwnerTask): String {
    val bot = task.botName ?: "A bot"
    return when (task.state) {
        "needs_you" ->
            if (task.approvals + task.questions > 0) {
                listOfNotNull(
                    task.approvals.takeIf { it > 0 }?.let { plural(it, "approval") },
                    task.questions.takeIf { it > 0 }?.let { plural(it, "question") },
                ).joinToString(" and ") + " waiting for you"
            } else {
                task.trouble ?: task.code.firstNotNullOfOrNull { it.attention }.orEmpty()
            }
        "review", "done" -> firstLine(task.result ?: task.description)
        "working" -> task.code.firstOrNull { it.running }?.let { "Coding: ${it.title}" } ?: "$bot is working on it"
        "waiting" -> "Waiting on ${task.waitingFor ?: "someone"}"
        "suggested" -> task.description.ifBlank { "Suggested by $bot" }
        else -> firstLine(task.description)
    }
}

fun originLine(task: OwnerTask): String = when (task.origin) {
    "suggestion" -> "Suggested by ${task.botName ?: "a bot"}"
    "watch" -> "A watch you set"
    "bot" -> "Found by a watch"
    "schedule" -> "Started by a schedule"
    else -> "Started by you"
}

fun handedLine(botName: String?, routed: String): String {
    val bot = botName ?: "a bot"
    return when (routed) {
        "matched" -> "Handed to $bot, the closest match"
        "fallback" -> "No bot matched, so $bot took it"
        else -> "Handed to $bot"
    }
}

fun deleteTaskText(task: OwnerTask): String =
    if (task.botId != null) "The task and its thread are deleted. Code it started is kept." else "The task is permanently deleted."

val DISMISS_REASONS = listOf("Not relevant", "Already done", "Not now")

data class CodeEngine(val key: String, val label: String, val hint: String)

val CODE_ENGINES = listOf(
    CodeEngine("auto", "Default (T3 Code)", "Code changes run in T3 Code, or here when it cannot be reached."),
    CodeEngine("here", "Here", "Every code change for this task runs here."),
    CodeEngine("t3", "T3 Code", "Every code change runs in T3 Code, or here when it cannot be reached."),
)

fun codeEngineLabel(key: String): String = CODE_ENGINES.firstOrNull { it.key == key }?.label ?: "Default (T3 Code)"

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

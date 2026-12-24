package groot.mobile.data.api

import org.json.JSONObject

data class HandoffThread(val link: String, val threadId: String)

data class HandoffPullRequest(val url: String, val state: String)

data class CodeHandoff(
    val id: String,
    val title: String,
    val repo: String?,
    val status: String,
    val summary: String?,
    val question: String?,
    val threads: List<HandoffThread>,
    val pullRequests: List<HandoffPullRequest>,
    val botId: String,
    val botName: String,
    val conversationId: String?,
    val inTask: Boolean,
    val createdAt: Long,
    val updatedAt: Long,
    val dismissed: Boolean = false,
) {
    val asksOwner: Boolean get() = status == "needs_user" && !dismissed

    companion object {
        fun from(json: JSONObject): CodeHandoff {
            val bot = json.objOrNull("bot")
            return CodeHandoff(
                id = json.string("id"),
                title = json.string("title"),
                repo = json.stringOrNull("repo"),
                status = json.string("status"),
                summary = json.stringOrNull("summary"),
                question = json.stringOrNull("question"),
                threads = json.arr("threads").mapObjects { HandoffThread(it.string("link"), it.string("threadId")) },
                pullRequests = json.arr("pullRequests").mapObjects { HandoffPullRequest(it.string("url"), it.string("state")) },
                botId = bot?.string("id").orEmpty(),
                botName = bot?.string("name").orEmpty(),
                conversationId = json.stringOrNull("conversationId"),
                inTask = json.bool("inTask"),
                createdAt = json.instant("createdAt"),
                updatedAt = json.instant("updatedAt"),
                dismissed = json.bool("dismissed"),
            )
        }
    }
}

enum class TaskState(val wire: String?) {
    NeedsYou("needs_you"),
    Review("review"),
    Working("working"),
    Waiting("waiting"),
    Suggested("suggested"),
    Todo("todo"),
    Done("done"),
    Unknown(null),
    ;

    companion object {
        fun of(wire: String?): TaskState = entries.firstOrNull { it.wire == wire } ?: Unknown
    }
}

enum class TaskOrigin(val wire: String?) {
    You("you"),
    Bot("bot"),
    Suggestion("suggestion"),
    Schedule("schedule"),
    Watch("watch"),
    Unknown(null),
    ;

    companion object {
        fun of(wire: String?): TaskOrigin = entries.firstOrNull { it.wire == wire } ?: Unknown
    }
}

data class OwnerTask(
    val id: String,
    val title: String,
    val description: String,
    val status: String,
    val priority: String,
    val dueAt: Long?,
    val completedAt: Long?,
    val createdAt: Long,
    val botId: String? = null,
    val botName: String? = null,
    val conversationId: String? = null,
    val origin: TaskOrigin = TaskOrigin.You,
    val state: TaskState = if (status == "done") TaskState.Done else TaskState.Todo,
    val result: String? = null,
    val trouble: String? = null,
    val waitingFor: String? = null,
    val closeProposed: Boolean = false,
    val approvals: Int = 0,
    val questions: Int = 0,
    val code: List<CodeHandoff> = emptyList(),
) {
    companion object {
        fun from(json: JSONObject): OwnerTask {
            val bot = json.objOrNull("bot")
            val waits = json.objOrNull("waits")
            val status = json.string("status", "todo")
            return OwnerTask(
                id = json.string("id"),
                title = json.string("title"),
                description = json.string("description"),
                status = status,
                priority = json.string("priority", "medium"),
                dueAt = json.instantOrNull("dueAt"),
                completedAt = json.instantOrNull("completedAt"),
                createdAt = json.instant("createdAt"),
                botId = bot?.string("id"),
                botName = bot?.string("name"),
                conversationId = json.stringOrNull("conversationId"),
                origin = TaskOrigin.of(json.string("origin", "you")),
                state = TaskState.of(json.string("state", if (status == "done") "done" else "todo")),
                result = json.stringOrNull("result"),
                trouble = json.stringOrNull("trouble"),
                waitingFor = json.stringOrNull("waitingFor"),
                closeProposed = json.bool("closeProposed"),
                approvals = waits?.int("approvals") ?: 0,
                questions = waits?.int("questions") ?: 0,
                code = json.arr("code").mapObjects(CodeHandoff::from),
            )
        }
    }
}

data class TaskBotRef(val id: String, val name: String)

data class TaskHandOver(val task: OwnerTask, val routed: String, val alternative: TaskBotRef? = null) {
    companion object {
        fun from(json: JSONObject) = TaskHandOver(
            task = OwnerTask.from(json.objOrNull("task") ?: JSONObject()),
            routed = json.string("routed", "chosen"),
            alternative = json.objOrNull("alternative")?.let { TaskBotRef(it.string("id"), it.string("name")) },
        )
    }
}

data class WatchPrompt(val kind: String, val body: String?)

data class TaskMessage(
    val id: String,
    val fromOwner: Boolean,
    val text: String,
    val failed: Boolean,
    val tools: List<String>,
    val watch: WatchPrompt? = null,
) {
    companion object {
        fun from(json: JSONObject): TaskMessage {
            val failed = json.bool("failed")
            val text = json.string("text")
            return TaskMessage(
                id = json.string("id"),
                fromOwner = json.string("role") == "user",
                text = if (failed && text.isBlank()) json.stringOrNull("error") ?: "The model failed." else text,
                failed = failed,
                tools = json.arr("tools").strings(),
                watch = json.objOrNull("watch")?.let { WatchPrompt(it.string("kind"), it.stringOrNull("body")) },
            )
        }
    }
}

sealed interface TaskWait {
    val taskId: Int

    data class Approval(override val taskId: Int, val tool: String, val preview: String) : TaskWait

    data class Question(override val taskId: Int, val questions: List<OwnerQuestion>) : TaskWait

    data class Unknown(override val taskId: Int) : TaskWait

    companion object {
        fun from(json: JSONObject): TaskWait = when (json.string("kind")) {
            "approval" -> Approval(json.int("taskId"), json.string("tool"), json.string("preview"))
            "question" -> Question(json.int("taskId"), json.arr("questions").mapObjects(::ownerQuestion))
            else -> Unknown(json.int("taskId"))
        }
    }
}

data class TaskThread(val messages: List<TaskMessage>, val waits: List<TaskWait>, val busy: Boolean) {
    companion object {
        fun from(json: JSONObject) = TaskThread(
            messages = json.arr("messages").mapObjects(TaskMessage::from),
            waits = json.arr("waits").mapObjects(TaskWait::from),
            busy = json.bool("busy"),
        )
    }
}

data class WatchHookStatus(val exists: Boolean, val madeAt: Long?) {
    companion object {
        fun from(json: JSONObject) = WatchHookStatus(json.bool("exists"), json.instantOrNull("madeAt"))
    }
}

data class MadeWatchHook(val url: String, val madeAt: Long)

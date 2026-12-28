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

enum class TaskPhase(val wire: String?) {
    Todo("todo"),
    Running("running"),
    Waiting("waiting"),
    Reported("reported"),
    Stopped("stopped"),
    Failed("failed"),
    Done("done"),
    Unknown(null),
    ;

    companion object {
        fun of(wire: String?): TaskPhase = entries.firstOrNull { it.wire == wire } ?: Unknown
    }
}

enum class AskKind(val wire: String?) {
    Approve("approve"),
    Answer("answer"),
    Fix("fix"),
    SignIn("sign_in"),
    Due("due"),
    Unknown(null),
    ;

    companion object {
        fun of(wire: String?): AskKind = entries.firstOrNull { it.wire == wire } ?: Unknown
    }
}

data class TaskAsk(val kind: AskKind, val since: Long, val summary: String) {
    companion object {
        fun from(json: JSONObject) = TaskAsk(AskKind.of(json.string("kind")), json.instant("since"), json.string("summary"))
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
    val updatedAt: Long = createdAt,
    val botId: String? = null,
    val botName: String? = null,
    val conversationId: String? = null,
    val origin: TaskOrigin = TaskOrigin.You,
    val phase: TaskPhase = if (status == "done") TaskPhase.Done else TaskPhase.Todo,
    val ask: TaskAsk? = null,
    val unread: Boolean = false,
    val snoozedUntil: Long? = null,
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
                updatedAt = json.instant("updatedAt"),
                botId = bot?.string("id"),
                botName = bot?.string("name"),
                conversationId = json.stringOrNull("conversationId"),
                origin = TaskOrigin.of(json.string("origin", "you")),
                phase = TaskPhase.of(json.string("phase", if (status == "done") "done" else "todo")),
                ask = json.objOrNull("ask")?.let(TaskAsk::from),
                unread = json.bool("unread"),
                snoozedUntil = json.instantOrNull("snoozedUntil"),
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

data class TaskBotRef(val id: String, val name: String) {
    companion object {
        fun from(json: JSONObject) = TaskBotRef(json.string("id"), json.string("name"))
    }
}

enum class OutsideAskKind(val wire: String?) {
    Chat("chat"),
    Handoff("handoff"),
    SignIn("t3code_sign_in"),
    Unknown(null),
    ;

    companion object {
        fun of(wire: String?): OutsideAskKind = entries.firstOrNull { it.wire == wire } ?: Unknown
    }
}

data class OutsideAsk(
    val key: String,
    val kind: OutsideAskKind,
    val title: String,
    val ask: TaskAsk,
    val snoozedUntil: Long?,
    val bot: TaskBotRef? = null,
    val handoff: CodeHandoff? = null,
) {
    companion object {
        fun from(json: JSONObject) = OutsideAsk(
            key = json.string("key"),
            kind = OutsideAskKind.of(json.string("kind")),
            title = json.string("title"),
            ask = TaskAsk.from(json.objOrNull("ask") ?: JSONObject()),
            snoozedUntil = json.instantOrNull("snoozedUntil"),
            bot = json.objOrNull("bot")?.let(TaskBotRef::from),
            handoff = json.objOrNull("handoff")?.let(CodeHandoff::from),
        )
    }
}

data class TaskHome(val tasks: List<OwnerTask>, val asks: List<OutsideAsk> = emptyList(), val needsYou: Int = 0) {
    companion object {
        fun from(json: JSONObject) = TaskHome(
            tasks = json.arr("tasks").mapObjects(OwnerTask::from),
            asks = json.arr("asks").mapObjects(OutsideAsk::from),
            needsYou = json.int("needsYou"),
        )
    }
}

fun taskAskKey(taskId: String): String = "task:$taskId"

data class TaskHandOver(val task: OwnerTask, val routed: String, val alternative: TaskBotRef? = null) {
    companion object {
        fun from(json: JSONObject) = TaskHandOver(
            task = OwnerTask.from(json.objOrNull("task") ?: JSONObject()),
            routed = json.string("routed", "chosen"),
            alternative = json.objOrNull("alternative")?.let(TaskBotRef::from),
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

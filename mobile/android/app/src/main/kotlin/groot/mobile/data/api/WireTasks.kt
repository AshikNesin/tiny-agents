package groot.mobile.data.api

import org.json.JSONObject

data class TaskCodeRun(val threadId: String, val title: String, val running: Boolean, val attention: String?) {
    companion object {
        fun from(json: JSONObject) = TaskCodeRun(
            threadId = json.string("threadId"),
            title = json.string("title"),
            running = json.bool("running"),
            attention = json.stringOrNull("attention"),
        )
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
    val origin: String = "you",
    val state: String = if (status == "done") "done" else "todo",
    val result: String? = null,
    val trouble: String? = null,
    val waitingFor: String? = null,
    val closeProposed: Boolean = false,
    val codeEngine: String = "auto",
    val approvals: Int = 0,
    val questions: Int = 0,
    val code: List<TaskCodeRun> = emptyList(),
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
                origin = json.string("origin", "you"),
                state = json.string("state", if (status == "done") "done" else "todo"),
                result = json.stringOrNull("result"),
                trouble = json.stringOrNull("trouble"),
                waitingFor = json.stringOrNull("waitingFor"),
                closeProposed = json.bool("closeProposed"),
                codeEngine = json.string("codeEngine", "auto"),
                approvals = waits?.int("approvals") ?: 0,
                questions = waits?.int("questions") ?: 0,
                code = json.arr("code").mapObjects(TaskCodeRun::from),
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

    companion object {
        fun from(json: JSONObject): TaskWait =
            if (json.string("kind") == "approval") {
                Approval(json.int("taskId"), json.string("tool"), json.string("preview"))
            } else {
                Question(json.int("taskId"), json.arr("questions").mapObjects(::ownerQuestion))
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

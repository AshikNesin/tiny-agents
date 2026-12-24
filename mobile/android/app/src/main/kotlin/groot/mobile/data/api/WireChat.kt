package groot.mobile.data.api

import org.json.JSONObject

internal const val UNKNOWN_STATE = "Unknown, update the app"
internal const val UNKNOWN_NOTE = "unknown, update the app"

enum class MessageRole(val wire: String?) {
    User("user"),
    Assistant("assistant"),
    Marker("marker"),
    Unknown(null),
    ;

    companion object {
        fun of(wire: String?): MessageRole = entries.firstOrNull { it.wire == wire } ?: Unknown
    }
}

enum class MessageStatus(val wire: String?) {
    Done("done"),
    Streaming("streaming"),
    Stopped("stopped"),
    Error("error"),
    Unanswered("unanswered"),
    Unknown(null),
    ;

    companion object {
        fun of(wire: String?): MessageStatus = entries.firstOrNull { it.wire == wire } ?: Unknown
    }
}

enum class ToolStatus(val wire: String?) {
    Pending("pending"),
    Running("running"),
    AwaitingApproval("awaiting_approval"),
    AwaitingAnswer("awaiting_answer"),
    Done("done"),
    Error("error"),
    AwaitingCredentials("awaiting_credentials"),
    AwaitingTakeover("awaiting_takeover"),
    Denied("denied"),
    Expired("expired"),
    Interrupted("interrupted"),
    Aborted("aborted"),
    Unknown(null),
    ;

    companion object {
        fun of(wire: String?): ToolStatus = entries.firstOrNull { it.wire == wire } ?: Unknown
    }
}

data class AttachmentRef(
    val uploadId: String,
    val kind: String,
    val name: String,
    val mimeType: String,
    val size: Long,
    val width: Int? = null,
    val height: Int? = null,
    val status: String? = null,
) {
    val isImage: Boolean get() = kind == "image"

    fun toJson(): JSONObject = jsonOfNotNull(
        "uploadId" to uploadId, "kind" to kind, "name" to name, "mimeType" to mimeType,
        "size" to size, "width" to width, "height" to height, "status" to status,
    )

    companion object {
        fun from(json: JSONObject) = AttachmentRef(
            uploadId = json.string("uploadId"),
            kind = json.string("kind", "file"),
            name = json.string("name"),
            mimeType = json.string("mimeType", "application/octet-stream"),
            size = json.long("size"),
            width = json.intOrNull("width"),
            height = json.intOrNull("height"),
            status = json.stringOrNull("status"),
        )
    }
}

data class ChatAuthor(val id: Int, val name: String)

data class ChatPeer(val kind: String, val name: String)

data class VaultUse(
    val handle: String,
    val label: String,
    val kind: String,
    val tool: String,
    val target: String,
    val cardBrand: String?,
    val cardLast4: String?,
    val username: String?,
    val grantable: Boolean,
    val env: List<String>,
    val hosts: List<String>,
)

data class CredentialField(val key: String, val label: String, val type: String, val required: Boolean)

data class CredentialRequest(
    val status: String,
    val origin: String,
    val title: String,
    val purpose: String,
    val fields: List<CredentialField>,
    val filled: List<String>,
    val savedHandle: String?,
)

data class Takeover(val status: String, val reason: String)

data class Source(val url: String, val title: String)

data class HandoffCard(val id: String, val title: String, val repo: String?)

data class QuestionOption(val label: String, val description: String?)

data class OwnerQuestion(
    val question: String,
    val description: String?,
    val options: List<QuestionOption>,
    val multiple: Boolean,
)

internal fun ownerQuestion(json: JSONObject) = OwnerQuestion(
    question = json.string("question"),
    description = json.stringOrNull("description"),
    options = json.arr("options").mapObjects { o -> QuestionOption(o.string("label"), o.stringOrNull("description")) },
    multiple = json.bool("multiple"),
)

data class OwnerAnswer(val selected: List<String>, val text: String? = null) {
    fun toJson(): JSONObject = jsonOfNotNull("selected" to selected, "text" to text?.takeIf { it.isNotBlank() })
}

data class ToolCall(
    val id: String,
    val name: String,
    val args: Map<String, Any?>,
    val status: ToolStatus,
    val output: String? = null,
    val durationMs: Long? = null,
    val waitedMs: Long? = null,
    val taskId: Int? = null,
    val approval: String? = null,
    val expiresAt: Long? = null,
    val vault: VaultUse? = null,
    val credentials: CredentialRequest? = null,
    val takeover: Takeover? = null,
    val sources: List<Source> = emptyList(),
    val code: HandoffCard? = null,
    val questions: List<OwnerQuestion>? = null,
    val answers: List<OwnerAnswer>? = null,
    val image: Boolean = false,
    val artifact: ArtifactRef? = null,
    val gated: String? = null,
) {
    companion object {
        fun from(json: JSONObject) = ToolCall(
            id = json.string("id"),
            name = json.string("name"),
            args = json.objOrNull("args")?.toPlainMap() ?: emptyMap(),
            status = ToolStatus.of(json.stringOrNull("status")),
            output = json.stringOrNull("output"),
            durationMs = json.longOrNull("durationMs"),
            waitedMs = json.longOrNull("waitedMs"),
            image = json.bool("image"),
            artifact = json.objOrNull("artifact")?.let(ArtifactRef::from),
            taskId = json.intOrNull("taskId"),
            approval = json.stringOrNull("approval"),
            gated = json.stringOrNull("gated"),
            expiresAt = json.longOrNull("expiresAt"),
            vault = json.objOrNull("vault")?.let { v ->
                val card = v.objOrNull("card")
                VaultUse(
                    handle = v.string("handle"),
                    label = v.string("label"),
                    kind = v.string("kind"),
                    tool = v.string("tool"),
                    target = v.string("target"),
                    cardBrand = card?.stringOrNull("brand"),
                    cardLast4 = card?.stringOrNull("last4"),
                    username = v.stringOrNull("username"),
                    grantable = v.bool("grantable"),
                    env = v.arr("env").strings(),
                    hosts = v.arr("hosts").strings(),
                )
            },
            credentials = json.objOrNull("credentials")?.let { c ->
                CredentialRequest(
                    status = c.string("status"),
                    origin = c.string("origin"),
                    title = c.string("title"),
                    purpose = c.string("purpose"),
                    fields = c.arr("fields").mapObjects { f ->
                        CredentialField(f.string("key"), f.string("label"), f.string("type", "text"), f.bool("required"))
                    },
                    filled = c.arr("filled").strings(),
                    savedHandle = c.stringOrNull("savedHandle"),
                )
            },
            takeover = json.objOrNull("takeover")?.let { Takeover(it.string("status"), it.string("reason")) },
            sources = json.arr("sources").mapObjects { Source(it.string("url"), it.string("title")) },
            code = json.objOrNull("code")?.let { HandoffCard(it.string("id"), it.string("title"), it.stringOrNull("repo")) },
            questions = json.arrOrNull("questions")?.mapObjects(::ownerQuestion),
            answers = json.arrOrNull("answers")?.mapObjects { a -> OwnerAnswer(a.arr("selected").strings(), a.stringOrNull("text")) },
        )
    }
}

data class ChatMessage(
    val id: String,
    val role: MessageRole,
    val text: String,
    val attachments: List<AttachmentRef> = emptyList(),
    val requestId: String? = null,
    val peer: ChatPeer? = null,
    val author: ChatAuthor? = null,
    val toolCalls: List<ToolCall> = emptyList(),
    val reasoning: String? = null,
    val status: MessageStatus = MessageStatus.Done,
    val error: String? = null,
    val model: String? = null,
    val createdAt: Long = 0L,
    val marker: String? = null,
    val quiet: Boolean = false,
    val sent: List<String> = emptyList(),
    val startedAt: Long? = null,
) {
    companion object {
        fun from(json: JSONObject) = ChatMessage(
            id = json.string("id"),
            role = MessageRole.of(json.string("role")),
            text = json.string("text"),
            attachments = json.arrOrNull("attachments")?.mapObjects(AttachmentRef::from).orEmpty(),
            requestId = json.stringOrNull("requestId"),
            peer = json.objOrNull("peer")?.let { ChatPeer(it.string("kind"), it.stringOrNull("name") ?: it.string("hostName")) },
            author = json.objOrNull("author")?.let { ChatAuthor(it.int("id"), it.string("name")) },
            toolCalls = json.arrOrNull("toolCalls")?.mapObjects(ToolCall::from).orEmpty(),
            reasoning = json.stringOrNull("reasoning")?.takeIf { it.isNotEmpty() },
            status = MessageStatus.of(json.string("status")),
            error = json.stringOrNull("error"),
            model = json.stringOrNull("model"),
            createdAt = json.long("createdAt"),
            marker = json.stringOrNull("marker"),
            quiet = json.boolOrNull("quiet") ?: false,
            sent = json.arrOrNull("sent")?.strings().orEmpty(),
        )
    }
}

data class QueuedMessage(
    val requestId: String,
    val mode: String,
    val text: String,
    val attachments: List<AttachmentRef> = emptyList(),
    val author: ChatAuthor? = null,
) {
    companion object {
        fun from(json: JSONObject) = QueuedMessage(
            requestId = json.string("requestId"),
            mode = json.string("mode", "followUp"),
            text = json.string("text"),
            attachments = json.arr("attachments").mapObjects(AttachmentRef::from),
            author = json.objOrNull("author")?.let { ChatAuthor(it.int("id"), it.string("name")) },
        )
    }
}

data class ChatState(
    val messages: List<ChatMessage>,
    val busy: Boolean,
    val queued: List<QueuedMessage>,
    val hasMore: Boolean,
) {
    companion object {
        fun from(json: JSONObject) = ChatState(
            messages = json.arr("messages").mapObjects(ChatMessage::from),
            busy = json.bool("busy"),
            queued = json.arr("queued").mapObjects(QueuedMessage::from),
            hasMore = json.bool("hasMore"),
        )
    }
}

data class ChatPage(val messages: List<ChatMessage>, val hasMore: Boolean) {
    companion object {
        fun from(json: JSONObject) = ChatPage(json.arr("messages").mapObjects(ChatMessage::from), json.bool("hasMore"))
    }
}

enum class RoutineRunStatus(val wire: String?) {
    Running("running"),
    Delivered("delivered"),
    Quiet("quiet"),
    Skipped("skipped"),
    NeedsYou("needs_you"),
    Failed("failed"),
    Cancelled("cancelled"),
    Unknown(null),
    ;

    companion object {
        fun of(wire: String?): RoutineRunStatus = entries.firstOrNull { it.wire == wire } ?: Unknown
    }
}

data class RoutineRunCard(
    val id: String,
    val routineId: String,
    val routineName: String,
    val status: RoutineRunStatus,
    val trigger: String,
    val scheduledFor: Long,
    val finishedAt: Long,
    val output: String?,
    val error: String?,
) {
    companion object {
        fun from(json: JSONObject) = RoutineRunCard(
            id = json.string("id"),
            routineId = json.string("routineId"),
            routineName = json.string("routineName"),
            status = RoutineRunStatus.of(json.string("status")),
            trigger = json.string("trigger"),
            scheduledFor = json.instant("scheduledFor"),
            finishedAt = json.instant("finishedAt"),
            output = json.stringOrNull("output"),
            error = json.stringOrNull("error"),
        )
    }
}

sealed interface BotStreamEvent {
    data class Snapshot(val state: ChatState) : BotStreamEvent
    data class Upsert(val message: ChatMessage) : BotStreamEvent
    data class Remove(val id: String) : BotStreamEvent
    data class Delta(val id: String, val text: String?, val reasoning: String?) : BotStreamEvent
    data class Queued(val items: List<QueuedMessage>) : BotStreamEvent
    data class Busy(val busy: Boolean) : BotStreamEvent
    data class RoutineRuns(val runs: List<RoutineRunCard>) : BotStreamEvent
    data class RoutineRun(val run: RoutineRunCard) : BotStreamEvent
    data class Yolo(val on: Boolean) : BotStreamEvent
    data object Ping : BotStreamEvent
    data class StreamError(val message: String) : BotStreamEvent

    companion object {
        fun from(json: JSONObject): BotStreamEvent? = when (json.string("type")) {
            "snapshot" -> Snapshot(ChatState.from(json.objOrNull("state") ?: JSONObject()))
            "upsert" -> json.objOrNull("message")?.let { Upsert(ChatMessage.from(it)) }
            "remove" -> Remove(json.string("id"))
            "delta" -> Delta(json.string("id"), json.stringOrNull("text"), json.stringOrNull("reasoning"))
            "queued" -> Queued(json.arr("items").mapObjects(QueuedMessage::from))
            "busy" -> Busy(json.bool("busy"))
            "routine-runs" -> RoutineRuns(json.arr("runs").mapObjects(RoutineRunCard::from))
            "routine-run" -> json.objOrNull("run")?.let { RoutineRun(RoutineRunCard.from(it)) }
            "yolo" -> Yolo(json.bool("on"))
            "ping" -> Ping
            "error" -> StreamError(json.string("message", "error"))
            else -> null
        }
    }
}

sealed interface FeedEvent {
    data class BusySnapshot(val busy: Set<String>) : FeedEvent

    data class Activity(val conversation: String, val busy: Boolean, val approvals: Int, val questions: Int) : FeedEvent
    data class Connection(val id: String, val status: ConnectionStatus, val error: String?) : FeedEvent
    data object ModelsChanged : FeedEvent
    data object TasksChanged : FeedEvent

    companion object {
        fun from(json: JSONObject): FeedEvent? = when (json.string("type")) {
            "activity" ->
                json.stringOrNull("conversation")?.let { Activity(it, json.bool("busy"), json.int("approvals"), json.int("questions")) }
                    ?: BusySnapshot(json.arr("busy").strings().toSet())
            "connection" -> Connection(json.string("id"), ConnectionStatus.of(json.string("status")), json.stringOrNull("error"))
            "models.changed" -> ModelsChanged
            "tasks.changed" -> TasksChanged
            else -> null
        }
    }
}

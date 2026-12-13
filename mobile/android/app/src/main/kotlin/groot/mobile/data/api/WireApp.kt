package groot.mobile.data.api

import org.json.JSONObject

data class SessionUser(val id: Int, val email: String, val name: String?) {
    companion object {
        fun from(json: JSONObject) = SessionUser(json.int("id"), json.string("email"), json.stringOrNull("name"))
    }
}

data class BotListEntry(
    val id: String,
    val conversationId: String,
    val name: String,
    val description: String,
    val modelId: String?,
    val lastMessagePreview: String?,
    val lastActivityAt: Long,
    val lastReadAt: Long?,
    val unread: Boolean,
    val replying: Boolean,
    val approvals: Int,
    val questions: Int,
    val pinnedAt: Long?,
) {
    val needsYou: Boolean get() = approvals + questions > 0

    companion object {
        fun from(json: JSONObject) = BotListEntry(
            id = json.string("id"),
            conversationId = json.string("conversationId"),
            name = json.string("name"),
            description = json.string("description"),
            modelId = json.stringOrNull("modelId"),
            lastMessagePreview = json.stringOrNull("lastMessagePreview"),
            lastActivityAt = json.instant("lastActivityAt"),
            lastReadAt = json.instantOrNull("lastReadAt"),
            unread = json.bool("unread"),
            replying = json.bool("replying"),
            approvals = json.int("approvals"),
            questions = json.int("questions"),
            pinnedAt = json.instantOrNull("pinnedAt"),
        )
    }
}

data class Bot(
    val id: String,
    val name: String,
    val description: String,
    val systemPrompt: String,
    val modelId: String?,
    val conversationId: String,
    val lastReadAt: Long?,
    val memoryEnabled: Boolean,
    val autoReview: Boolean,
    val yoloByDefault: Boolean,
    val pinnedAt: Long?,
    val browserProfile: String,
    val toolPermissions: Map<String, String>,
    val skillIds: List<String>,
    val connectionIds: List<String>,
    val guestIds: List<Int>,
) {
    companion object {
        fun from(json: JSONObject) = Bot(
            id = json.string("id"),
            name = json.string("name"),
            description = json.string("description"),
            systemPrompt = json.string("systemPrompt"),
            modelId = json.stringOrNull("modelId"),
            conversationId = json.string("conversationId"),
            lastReadAt = json.instantOrNull("lastReadAt"),
            memoryEnabled = json.bool("memoryEnabled", true),
            autoReview = json.bool("autoReview"),
            yoloByDefault = json.bool("yoloByDefault"),
            pinnedAt = json.instantOrNull("pinnedAt"),
            browserProfile = json.string("browserProfile", "shared"),
            toolPermissions = json.stringMap("toolPermissions"),
            skillIds = json.arr("skillIds").strings(),
            connectionIds = json.arr("connectionIds").strings(),
            guestIds = json.arr("guestIds").ints(),
        )
    }
}

data class BotDraft(
    val name: String? = null,
    val description: String? = null,
    val systemPrompt: String? = null,
    val modelId: String? = null,
    val toolPermissions: Map<String, String>? = null,
    val skillIds: List<String>? = null,
    val connectionIds: List<String>? = null,
    val guestIds: List<Int>? = null,
    val memoryEnabled: Boolean? = null,
    val autoReview: Boolean? = null,
    val yoloByDefault: Boolean? = null,
    val browserProfile: String? = null,
) {
    fun toJson(): JSONObject = jsonOfNotNull(
        "name" to name, "description" to description, "systemPrompt" to systemPrompt, "modelId" to modelId,
        "toolPermissions" to toolPermissions, "skillIds" to skillIds, "connectionIds" to connectionIds,
        "guestIds" to guestIds, "memoryEnabled" to memoryEnabled, "autoReview" to autoReview,
        "yoloByDefault" to yoloByDefault, "browserProfile" to browserProfile,
    )
}

data class PastChat(
    val id: String,
    val title: String?,
    val startedAt: Long,
    val endedAt: Long,
    val lastMessagePreview: String?,
    val messageCount: Int,
) {
    companion object {
        fun from(json: JSONObject) = PastChat(
            id = json.string("id"),
            title = json.stringOrNull("title"),
            startedAt = json.instant("startedAt"),
            endedAt = json.instant("endedAt"),
            lastMessagePreview = json.stringOrNull("lastMessagePreview"),
            messageCount = json.int("messageCount"),
        )
    }
}

data class PastChatView(val chat: PastChat, val state: ChatState, val runs: List<RoutineRunCard>) {
    companion object {
        fun from(json: JSONObject) = PastChatView(
            chat = PastChat.from(json.objOrNull("chat") ?: JSONObject()),
            state = ChatState.from(json.objOrNull("state") ?: JSONObject()),
            runs = json.arr("runs").mapObjects(RoutineRunCard::from),
        )
    }
}

data class CatalogModel(
    val id: String,
    val name: String,
    val providerName: String,
    val upstreamId: String,
    val vision: Boolean,
    val reasoning: Boolean,
    val enabled: Boolean,
    val available: Boolean,
    val unavailableReason: String?,
    val note: String?,
) {
    companion object {
        fun from(json: JSONObject) = CatalogModel(
            id = json.string("id"),
            name = json.string("name"),
            providerName = json.string("providerName"),
            upstreamId = json.string("upstreamId"),
            vision = json.bool("vision"),
            reasoning = json.bool("reasoning"),
            enabled = json.bool("enabled", true),
            available = json.bool("available", true),
            unavailableReason = json.stringOrNull("unavailableReason"),
            note = json.stringOrNull("note"),
        )
    }
}

data class ProviderSummary(val id: String, val name: String, val kind: String, val status: String, val enabled: Boolean, val modelCount: Int)

data class ModelsResponse(
    val models: List<CatalogModel>,
    val defaultModelId: String?,
    val canAnswer: Boolean,
    val providers: List<ProviderSummary>,
) {
    companion object {
        val Empty = ModelsResponse(emptyList(), null, true, emptyList())

        fun from(json: JSONObject) = ModelsResponse(
            models = json.arr("models").mapObjects(CatalogModel::from),
            defaultModelId = json.stringOrNull("defaultModelId"),
            canAnswer = json.bool("canAnswer", true),
            providers = json.arr("providers").mapObjects {
                ProviderSummary(it.string("id"), it.string("name"), it.string("kind"), it.string("status"), it.bool("enabled", true), it.int("modelCount"))
            },
        )
    }
}

data class ToolInfo(
    val name: String,
    val label: String,
    val askLabel: String?,
    val description: String,
    val readOnly: Boolean,
    val allowByDefault: Boolean,
    val askOnly: Boolean,
    val unattendedOnly: Boolean,
) {
    val defaultPermission: String
        get() = if (askOnly) "ask" else if (readOnly || allowByDefault) "allow" else "ask"
}

data class Capability(
    val id: String,
    val kind: String,
    val name: String,
    val description: String,
    val tools: List<ToolInfo>,
    val setupHint: String?,
    val auto: Boolean,
) {
    companion object {
        fun from(json: JSONObject) = Capability(
            id = json.string("id"),
            kind = json.string("kind"),
            name = json.string("name"),
            description = json.string("description"),
            tools = json.arr("tools").mapObjects { t ->
                ToolInfo(
                    name = t.string("name"),
                    label = t.string("label"),
                    askLabel = t.stringOrNull("askLabel"),
                    description = t.string("description"),
                    readOnly = t.boolOrNull("readOnly") ?: false,
                    allowByDefault = t.boolOrNull("allowByDefault") ?: false,
                    askOnly = t.boolOrNull("askOnly") ?: false,
                    unattendedOnly = t.boolOrNull("unattendedOnly") ?: false,
                )
            },
            setupHint = json.stringOrNull("setupHint"),
            auto = json.boolOrNull("auto") ?: false,
        )
    }
}

data class LiveStatus(
    val configured: Boolean,
    val setupHint: String?,
    val active: Boolean,
    val starting: Boolean,
    val phase: String?,
    val error: String?,
    val driver: String?,
    val mode: String?,
    val url: String?,
    val scale: Double?,
    val width: Int?,
    val height: Int?,
    val takeover: String?,
) {
    val viewable: Boolean get() = active && mode != "headless"

    companion object {
        fun from(json: JSONObject) = LiveStatus(
            configured = json.boolOrNull("configured") ?: true,
            setupHint = json.stringOrNull("setupHint"),
            active = json.bool("active"),
            starting = json.bool("starting"),
            phase = json.stringOrNull("phase"),
            error = json.stringOrNull("error"),
            driver = json.stringOrNull("driver"),
            mode = json.stringOrNull("mode"),
            url = json.stringOrNull("url"),
            scale = json.doubleOrNull("scale"),
            width = json.intOrNull("width"),
            height = json.intOrNull("height"),
            takeover = json.stringOrNull("takeover"),
        )
    }
}

data class LiveProfile(
    val profile: String,
    val label: String,
    val botNames: List<String>,
    val status: LiveStatus,
)

data class LiveProfileList(
    val available: Boolean,
    val setupHint: String?,
    val width: Int?,
    val height: Int?,
    val profiles: List<LiveProfile>,
) {
    companion object {
        fun from(json: JSONObject): LiveProfileList {
            val rows = json.arrOrNull("browsers") ?: json.arr("desktops")
            val available = json.boolOrNull("liveView") ?: json.bool("configured", true)
            return LiveProfileList(
                available = available,
                setupHint = json.stringOrNull("setupHint"),
                width = json.intOrNull("width"),
                height = json.intOrNull("height"),
                profiles = rows.mapObjects { row ->
                    LiveProfile(
                        profile = row.string("profile"),
                        label = row.string("label"),
                        botNames = row.arr("bots").mapObjects { it.string("name") },
                        status = LiveStatus.from(row).copy(configured = available),
                    )
                },
            )
        }
    }
}

data class VncTicket(val path: String, val scale: Double) {
    companion object {
        fun from(json: JSONObject) = VncTicket(json.string("path"), json.doubleOrNull("scale") ?: 1.0)
    }
}

data class DesktopApp(val id: String, val name: String)

data class TerminalTab(val name: String, val process: String?, val attached: Boolean, val createdAt: Long) {
    companion object {
        fun from(json: JSONObject) =
            TerminalTab(json.string("name"), json.stringOrNull("process"), json.bool("attached"), json.instant("createdAt"))
    }
}

data class TerminalList(
    val status: String,
    val message: String?,
    val installCommand: String?,
    val tabs: List<TerminalTab>,
) {
    companion object {
        fun from(json: JSONObject): TerminalList {
            val status = json.objOrNull("status") ?: JSONObject()
            return TerminalList(
                status = status.string("kind", "ready"),
                message = status.stringOrNull("message"),
                installCommand = status.stringOrNull("installCommand"),
                tabs = json.arr("sessions").mapObjects(TerminalTab::from),
            )
        }
    }
}

data class UploadText(val status: String, val error: String?, val page: Int, val pages: Int, val text: String?, val rows: List<List<String>>, val entries: List<String>) {
    companion object {
        fun from(json: JSONObject): UploadText {
            val rows = json.arrOrNull("rows")
            return UploadText(
                status = json.string("status"),
                error = json.stringOrNull("error"),
                page = json.int("page", 1),
                pages = json.int("pages", 1),
                text = json.stringOrNull("text"),
                rows = rows?.let { (0 until it.length()).map { i -> it.optJSONArray(i)?.strings() ?: emptyList() } }.orEmpty(),
                entries = json.arrOrNull("entries")?.mapObjects { it.string("path", it.string("name")) }.orEmpty(),
            )
        }
    }
}

sealed interface Schedule {
    data class Once(val at: String) : Schedule
    data class Cron(val expr: String) : Schedule
    data class Interval(val minutes: Int) : Schedule

    fun toJson(): JSONObject = when (this) {
        is Once -> jsonOf("kind" to "once", "at" to at)
        is Cron -> jsonOf("kind" to "cron", "expr" to expr)
        is Interval -> jsonOf("kind" to "interval", "minutes" to minutes)
    }

    companion object {
        fun from(json: JSONObject?): Schedule = when (json?.string("kind")) {
            "once" -> Once(json.string("at"))
            "interval" -> Interval(json.int("minutes", 60))
            else -> Cron(json?.string("expr", "0 9 * * *") ?: "0 9 * * *")
        }
    }
}

data class Routine(
    val id: String,
    val botId: String,
    val botName: String,
    val name: String,
    val prompt: String,
    val schedule: Schedule,
    val scheduleDescription: String,
    val enabled: Boolean,
    val nextRunAt: Long?,
    val done: Boolean,
    val blockedStreak: Int,
    val pausedReason: String?,
) {
    val state: String
        get() = when {
            enabled -> if (blockedStreak > 0) "struggling" else "scheduled"
            pausedReason != null -> "auto_paused"
            done -> "done"
            else -> "paused"
        }

    companion object {
        fun from(json: JSONObject) = Routine(
            id = json.string("id"),
            botId = json.string("botId"),
            botName = json.string("botName"),
            name = json.string("name"),
            prompt = json.string("prompt"),
            schedule = Schedule.from(json.objOrNull("schedule")),
            scheduleDescription = json.string("scheduleDescription"),
            enabled = json.bool("enabled"),
            nextRunAt = json.instantOrNull("nextRunAt"),
            done = json.bool("done"),
            blockedStreak = json.int("blockedStreak"),
            pausedReason = json.stringOrNull("pausedReason"),
        )
    }
}

data class RoutineRun(
    val id: String,
    val routineId: String,
    val scheduledFor: Long,
    val status: String,
    val trigger: String,
    val finishedAt: Long?,
    val output: String?,
    val error: String?,
    val routineName: String?,
    val botName: String?,
) {
    companion object {
        fun from(json: JSONObject) = RoutineRun(
            id = json.string("id"),
            routineId = json.string("routineId"),
            scheduledFor = json.instant("scheduledFor"),
            status = json.string("status"),
            trigger = json.string("trigger"),
            finishedAt = json.instantOrNull("finishedAt"),
            output = json.stringOrNull("output"),
            error = json.stringOrNull("error"),
            routineName = json.stringOrNull("routineName"),
            botName = json.stringOrNull("botName"),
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
) {
    companion object {
        fun from(json: JSONObject) = OwnerTask(
            id = json.string("id"),
            title = json.string("title"),
            description = json.string("description"),
            status = json.string("status", "todo"),
            priority = json.string("priority", "medium"),
            dueAt = json.instantOrNull("dueAt"),
            completedAt = json.instantOrNull("completedAt"),
            createdAt = json.instant("createdAt"),
        )
    }
}

data class Skill(
    val id: String,
    val name: String,
    val description: String,
    val body: String,
    val fileCount: Int,
    val source: String,
    val sourceUrl: String?,
    val botIds: List<String>,
    val allBots: Boolean = false,
    val revision: Int = 1,
) {
    companion object {
        fun from(json: JSONObject) = Skill(
            id = json.string("id"),
            name = json.string("name"),
            description = json.string("description"),
            body = json.string("body"),
            fileCount = json.arr("files").length(),
            source = json.string("source", "manual"),
            sourceUrl = json.stringOrNull("sourceUrl"),
            botIds = json.arr("botIds").strings(),
            allBots = json.bool("allBots"),
            revision = json.int("revision", 1),
        )
    }
}

data class MemoryPage(
    val id: String,
    val scope: String,
    val botId: String?,
    val path: String,
    val summary: String,
    val content: String,
    val revision: Int,
    val lastSource: String,
    val charCount: Int,
    val charLimit: Int,
    val createdAt: Long,
    val updatedAt: Long,
) {
    companion object {
        fun from(json: JSONObject) = MemoryPage(
            id = json.string("id"),
            scope = json.string("scope", "bot"),
            botId = json.stringOrNull("botId"),
            path = json.string("path"),
            summary = json.string("summary"),
            content = json.string("content"),
            revision = json.int("revision", 1),
            lastSource = json.string("lastSource", "user"),
            charCount = json.int("charCount"),
            charLimit = json.int("charLimit", 3200),
            createdAt = json.instant("createdAt"),
            updatedAt = json.instant("updatedAt"),
        )
    }
}

data class MemoryPageLimits(
    val userMd: Int,
    val memoryMd: Int,
    val topicMd: Int,
    val topicIndex: Int,
    val summaryMax: Int,
) {
    companion object {
        fun from(json: JSONObject) = MemoryPageLimits(
            userMd = json.int("userMd", 1800),
            memoryMd = json.int("memoryMd", 3200),
            topicMd = json.int("topicMd", 12000),
            topicIndex = json.int("topicIndex", 1200),
            summaryMax = json.int("summaryMax", 140),
        )
    }
}

data class MemoryPages(
    val ownerPages: List<MemoryPage>,
    val botPages: Map<String, List<MemoryPage>>,
    val limits: MemoryPageLimits,
) {
    companion object {
        fun from(json: JSONObject): MemoryPages {
            val botMap = LinkedHashMap<String, List<MemoryPage>>()
            val rawBotPages = json.objOrNull("botPages")
            if (rawBotPages != null) {
                val keys = rawBotPages.keys()
                while (keys.hasNext()) {
                    val botId = keys.next()
                    botMap[botId] = rawBotPages.arr(botId).mapObjects(MemoryPage::from)
                }
            }
            return MemoryPages(
                ownerPages = json.arr("ownerPages").mapObjects(MemoryPage::from),
                botPages = botMap,
                limits = MemoryPageLimits.from(json.objOrNull("limits") ?: JSONObject()),
            )
        }
    }
}

data class MemoryPageSaveResult(
    val page: MemoryPage,
    val redacted: Boolean,
) {
    companion object {
        fun from(json: JSONObject) = MemoryPageSaveResult(
            page = MemoryPage.from(json.objOrNull("page") ?: JSONObject()),
            redacted = json.bool("redacted"),
        )
    }
}

data class MemoryRevision(
    val id: String,
    val pageId: String,
    val revision: Int,
    val source: String,
    val reason: String,
    val previousContent: String,
    val content: String,
    val previousSummary: String,
    val summary: String,
    val createdAt: Long,
) {
    companion object {
        fun from(json: JSONObject) = MemoryRevision(
            id = json.string("id"),
            pageId = json.string("pageId"),
            revision = json.int("revision", 1),
            source = json.string("source", "user"),
            reason = json.string("reason"),
            previousContent = json.string("previousContent"),
            content = json.string("content"),
            previousSummary = json.string("previousSummary"),
            summary = json.string("summary"),
            createdAt = json.instant("createdAt"),
        )
    }
}

data class MemoryDreamResult(
    val changed: Int,
    val paths: List<String>,
    val skippedReason: String?,
) {
    companion object {
        fun from(json: JSONObject) = MemoryDreamResult(
            changed = json.int("changed"),
            paths = json.arr("paths").strings(),
            skippedReason = json.stringOrNull("skippedReason"),
        )
    }
}

data class ConnectionTool(
    val name: String,
    val serverName: String,
    val label: String,
    val description: String,
    val readOnly: Boolean,
    val enabled: Boolean,
)

data class Connection(
    val id: String,
    val name: String,
    val url: String,
    val authType: String,
    val status: String,
    val error: String?,
    val tools: List<ConnectionTool>,
    val botIds: List<String>,
    val allBots: Boolean = false,
) {
    companion object {
        fun from(json: JSONObject) = Connection(
            id = json.string("id"),
            name = json.string("name"),
            url = json.string("url"),
            authType = json.string("authType", "none"),
            status = json.string("status", "connecting"),
            error = json.stringOrNull("error"),
            tools = json.arr("tools").mapObjects { t ->
                ConnectionTool(t.string("name"), t.string("serverName"), t.string("label"), t.string("description"), t.bool("readOnly"), t.bool("enabled", true))
            },
            botIds = json.arr("botIds").strings(),
            allBots = json.bool("allBots"),
        )
    }
}

data class VaultItem(
    val id: String,
    val handle: String,
    val kind: String,
    val backend: String,
    val audience: String,
    val label: String,
    val username: String?,
    val origins: List<String>,
    val hosts: List<String>,
    val injectName: String?,
    val injectFormat: String?,
    val tools: List<String>,
    val effectiveTools: List<String>,
    val bots: List<String>?,
    val policyApproval: String,
    val approval: String,
    val allowUnattended: Boolean,
    val whenToUse: String?,
    val cardBrand: String?,
    val cardLast4: String?,
    val cardExpiry: String?,
    val hasTotp: Boolean,
    val disabled: Boolean,
    val field: String?,
    val lastUsedAt: Long?,
    val lastUsedBy: String?,
    val updatedAt: Long,
) {
    companion object {
        fun from(json: JSONObject): VaultItem {
            val card = json.objOrNull("card")
            val inject = json.objOrNull("inject")
            val policyApproval = json.string("approval", "every_use")
            return VaultItem(
                id = json.string("id"),
                handle = json.string("handle"),
                kind = json.string("kind"),
                backend = json.string("backend", "local"),
                audience = json.string("audience", "bots"),
                label = json.string("label"),
                username = json.stringOrNull("username"),
                origins = json.arr("origins").strings(),
                hosts = json.arr("hosts").strings(),
                injectName = inject?.stringOrNull("name"),
                injectFormat = inject?.stringOrNull("format"),
                tools = json.arr("tools").strings(),
                effectiveTools = json.arr("effectiveTools").strings(),
                bots = json.arrOrNull("bots")?.strings(),
                policyApproval = policyApproval,
                approval = json.string("effectiveApproval", policyApproval),
                allowUnattended = json.bool("allowUnattended"),
                whenToUse = json.stringOrNull("whenToUse"),
                cardBrand = card?.stringOrNull("brand"),
                cardLast4 = card?.stringOrNull("last4"),
                cardExpiry = card?.stringOrNull("expiry")?.takeIf { it.isNotEmpty() },
                hasTotp = json.bool("hasTotp"),
                disabled = json.bool("disabled"),
                field = json.stringOrNull("field"),
                lastUsedAt = json.instantOrNull("lastUsedAt"),
                lastUsedBy = json.stringOrNull("lastUsedBy"),
                updatedAt = json.instant("updatedAt"),
            )
        }
    }
}

data class VaultBackendStatus(val state: String, val code: String?, val detail: String?) {
    val ready: Boolean get() = state == "ready"

    companion object {
        fun from(json: JSONObject?) = json?.let { VaultBackendStatus(it.string("state", "error"), it.stringOrNull("code"), it.stringOrNull("detail")) }
    }
}

data class VaultBackend(
    val name: String,
    val configured: Boolean,
    val read: VaultBackendStatus,
    val write: VaultBackendStatus?,
    val canCreate: Boolean,
) {
    val problem: VaultBackendStatus? get() = listOfNotNull(read, write).firstOrNull { !it.ready }

    companion object {
        fun from(json: JSONObject) = VaultBackend(
            name = json.string("name"),
            configured = json.bool("configured"),
            read = VaultBackendStatus.from(json.objOrNull("read")) ?: VaultBackendStatus("error", null, null),
            write = VaultBackendStatus.from(json.objOrNull("write")),
            canCreate = json.objOrNull("capabilities")?.bool("create") ?: false,
        )
    }
}

data class UnlinkedVaultItem(
    val backend: String,
    val externalId: String,
    val title: String,
    val kind: String,
    val urls: List<String>,
    val username: String?,
    val cardBrand: String?,
    val cardLast4: String?,
) {
    companion object {
        fun from(json: JSONObject): UnlinkedVaultItem {
            val card = json.objOrNull("card")
            return UnlinkedVaultItem(
                backend = json.string("backend"),
                externalId = json.string("externalId"),
                title = json.string("title"),
                kind = json.string("kind", "other"),
                urls = json.arr("urls").strings(),
                username = json.stringOrNull("username"),
                cardBrand = card?.stringOrNull("brand"),
                cardLast4 = card?.stringOrNull("last4"),
            )
        }
    }
}

data class VaultOverview(
    val backends: List<VaultBackend>,
    val primaryBackend: String,
    val items: List<VaultItem>,
    val unlinked: List<UnlinkedVaultItem>,
    val kindDefaults: Map<String, List<String>>,
    val movableToOnePassword: Int,
) {
    val primary: VaultBackend? get() = backends.firstOrNull { it.name == primaryBackend }

    val canCreate: Boolean get() = primary?.let { it.canCreate && it.problem == null } ?: false

    val createBlockedWhy: String?
        get() = if (canCreate) null else primary?.problem?.detail ?: "The vault backend isn't ready."

    companion object {
        fun from(json: JSONObject): VaultOverview {
            val defaults = json.objOrNull("kindDefaults")
            return VaultOverview(
                backends = json.arr("backends").mapObjects(VaultBackend::from),
                primaryBackend = json.string("primaryBackend", "local"),
                items = json.arr("items").mapObjects(VaultItem::from),
                unlinked = json.arr("unlinked").mapObjects(UnlinkedVaultItem::from),
                kindDefaults = defaults?.keys()?.asSequence()?.associateWith { defaults.arr(it).strings() }.orEmpty(),
                movableToOnePassword = json.int("movableToOnePassword"),
            )
        }
    }
}

data class VaultMoveResult(val moved: List<String>, val failed: List<Pair<String, String>>) {
    companion object {
        fun from(json: JSONObject) = VaultMoveResult(
            moved = json.arr("moved").strings(),
            failed = json.arr("failed").mapObjects { it.string("handle") to it.string("reason") },
        )
    }
}

data class VaultAuditEvent(
    val at: Long,
    val tool: String,
    val target: String,
    val outcome: String,
    val reason: String?,
    val unattended: Boolean = false,
)

data class VaultItemDetail(
    val item: VaultItem,
    val title: String,
    val urls: List<String>,
    val fields: List<String>,
    val stale: Boolean,
    val backendError: String?,
    val canReveal: Boolean,
    val canUpdate: Boolean,
    val canDelete: Boolean,
    val events: List<VaultAuditEvent>,
) {
    companion object {
        fun from(json: JSONObject): VaultItemDetail {
            val capabilities = json.objOrNull("capabilities")
            return VaultItemDetail(
                item = VaultItem.from(json.objOrNull("item") ?: JSONObject()),
                title = json.string("title"),
                urls = json.arr("urls").strings(),
                fields = json.arr("fields").strings(),
                stale = json.bool("stale"),
                backendError = json.stringOrNull("backendError"),
                canReveal = capabilities?.bool("reveal") ?: false,
                canUpdate = capabilities?.bool("update") ?: false,
                canDelete = capabilities?.bool("delete") ?: false,
                events = json.arr("events").mapObjects {
                    VaultAuditEvent(it.instant("at"), it.string("tool"), it.string("target"), it.string("outcome"), it.stringOrNull("reason"), it.bool("unattended"))
                },
            )
        }
    }
}

data class StepUpToken(val token: String, val expiresAt: Long) {
    companion object {
        fun from(json: JSONObject) = StepUpToken(json.string("token"), json.long("expiresAt"))
    }
}

data class CredentialRequestView(
    val taskId: Int,
    val botName: String?,
    val origin: String,
    val title: String,
    val purpose: String,
    val fields: List<CredentialField>,
    val savedHandle: String?,
    val expiresAt: Long,
) {
    companion object {
        fun from(json: JSONObject) = CredentialRequestView(
            taskId = json.int("taskId"),
            botName = json.objOrNull("bot")?.stringOrNull("name"),
            origin = json.string("origin"),
            title = json.string("title"),
            purpose = json.string("purpose"),
            fields = json.arr("fields").mapObjects { f ->
                CredentialField(f.string("key"), f.string("label"), f.string("type", "text"), f.bool("required"))
            },
            savedHandle = json.stringOrNull("savedHandle"),
            expiresAt = json.long("expiresAt"),
        )
    }
}

data class Guest(val id: Int, val email: String, val name: String?, val botIds: List<String>) {
    companion object {
        fun from(json: JSONObject) = Guest(json.int("id"), json.string("email"), json.stringOrNull("name"), json.arr("botIds").strings())
    }
}

data class PushDeviceBody(
    val endpoint: String,
    val p256dh: String,
    val auth: String,
    val distributor: String,
    val label: String?,
    val appVersion: String?,
) {
    fun toJson(): JSONObject = jsonOfNotNull(
        "endpoint" to endpoint,
        "keys" to jsonOf("p256dh" to p256dh, "auth" to auth),
        "distributor" to distributor,
        "label" to label,
        "appVersion" to appVersion,
    )
}

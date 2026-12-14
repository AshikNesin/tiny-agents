package groot.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.mobile.data.api.ArtifactDetail
import groot.mobile.data.api.ArtifactListItem
import groot.mobile.data.api.ArtifactVersion
import groot.mobile.data.api.ArtifactVersionSummary
import groot.mobile.data.api.AttachmentRef
import groot.mobile.data.api.Bot
import groot.mobile.data.api.BotListEntry
import groot.mobile.data.api.BotStreamEvent
import groot.mobile.data.api.Capability
import groot.mobile.data.api.ChangedFile
import groot.mobile.data.api.ChatPage
import groot.mobile.data.api.CodeHarness
import groot.mobile.data.api.CodeListEvent
import groot.mobile.data.api.CodeModel
import groot.mobile.data.api.CodeProject
import groot.mobile.data.api.CodeReview
import groot.mobile.data.api.CodeThreadEvent
import groot.mobile.data.api.CodeThreadSnapshot
import groot.mobile.data.api.CodeThreadSummary
import groot.mobile.data.api.Connection
import groot.mobile.data.api.FeedEvent
import groot.mobile.data.api.FileContents
import groot.mobile.data.api.Guest
import groot.mobile.data.api.JsonReadListener
import groot.mobile.data.api.JsonReads
import groot.mobile.data.api.LiveProfileList
import groot.mobile.data.api.LiveStatus
import groot.mobile.data.api.MemoryPages
import groot.mobile.data.api.MessageRole
import groot.mobile.data.api.ModelsResponse
import groot.mobile.data.api.NotificationSettingsView
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.PullConversation
import groot.mobile.data.api.PullThread
import groot.mobile.data.api.PushoverStatus
import groot.mobile.data.api.ReviewDraft
import groot.mobile.data.api.ReviewFinding
import groot.mobile.data.api.Routine
import groot.mobile.data.api.RoutineRun
import groot.mobile.data.api.Schedule
import groot.mobile.data.api.SessionUser
import groot.mobile.data.api.Skill
import groot.mobile.data.api.StepUpToken
import groot.mobile.data.api.TerminalList
import groot.mobile.data.api.TerminalTab
import groot.mobile.data.api.ThreadPulls
import groot.mobile.data.api.ThreadSettings
import groot.mobile.data.api.TranscriptItem
import groot.mobile.data.api.UploadText
import groot.mobile.data.api.VaultItem
import groot.mobile.data.api.VaultItemDetail
import groot.mobile.data.api.VaultOverview
import groot.mobile.data.api.VncTicket
import groot.mobile.data.api.arr
import groot.mobile.data.api.mapObjects
import groot.mobile.data.api.objOrNull
import groot.mobile.data.api.string
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.IdentityHashMap

@RunWith(AndroidJUnit4::class)
class WireFixturesTest {
    private val now = 1793946600000L

    private fun text(name: String): String {
        assertTrue("$name is missing from PARSERS", name in PARSERS)
        val stream = WireFixturesTest::class.java.getResourceAsStream("/wire/$name.json")
            ?: error("No fixture wire/$name.json: run pnpm mobile:fixtures in the tiny-agents root")
        return stream.use { it.readBytes().toString(Charsets.UTF_8) }
    }

    @Suppress("UNCHECKED_CAST")
    private fun <T> parsed(name: String): T = PARSERS.getValue(name)(JSONTokener(text(name)).nextValue()) as T

    private class Reads : JsonReadListener {
        val keys = IdentityHashMap<JSONObject, MutableSet<String>>()
        val missing = mutableListOf<Pair<JSONObject, String>>()

        override fun read(json: JSONObject, key: String, required: Boolean) {
            keys.getOrPut(json) { mutableSetOf() }.add(key)
            if (required && !json.has(key)) missing.add(json to key)
        }
    }

    private fun shapeProblems(name: String): List<String> {
        val fixture = JSONTokener(text(name)).nextValue()
        val reads = Reads()
        JsonReads.listener = reads
        try {
            PARSERS.getValue(name)(fixture)
        } finally {
            JsonReads.listener = null
        }
        val paths = IdentityHashMap<JSONObject, String>()
        val unread = sortedSetOf<String>()
        fun walk(value: Any?, path: String) {
            when (value) {
                is JSONArray -> for (i in 0 until value.length()) walk(value.opt(i), "$path[]")
                is JSONObject -> {
                    paths[value] = path
                    val read = reads.keys[value] ?: return
                    for (key in value.keys()) if (key in read) walk(value.opt(key), "$path.$key") else unread.add("$path.$key")
                }
            }
        }
        walk(fixture, "$")
        val ignored = IGNORED[name].orEmpty()
        val missing = reads.missing.map { (json, key) -> "${paths[json] ?: "<absent object>"}.$key" }.toSortedSet()
        return missing.map { "$name: the parser requires $it, which the server does not send; read it with an …OrNull reader" } +
            (unread - ignored).map { "$name: the parser never reads $it; read it, or add it to IGNORED if the app has no use for it" } +
            (ignored - unread).map { "$name: IGNORED lists $it, which is now read or no longer sent; remove it" }
    }

    @Test
    fun `every fixture's whole shape is what its parser reads`() {
        assertEquals("", PARSERS.keys.flatMap(::shapeProblems).joinToString("\n"))
    }

    @Test
    fun `every fixture the server writes has a parser`() {
        val dir = File(WireFixturesTest::class.java.getResource("/wire")!!.toURI())
        assertEquals(PARSERS.keys, dir.list()!!.map { it.removeSuffix(".json") }.toSet())
    }

    @Test
    fun `the signed-in user parses`() {
        val user = parsed<SessionUser>("get-auth-me")
        assertEquals(1, user.id)
        assertEquals("android-wire@example.com", user.email)
    }

    @Test
    fun `the bots list parses`() {
        val bots = parsed<List<BotListEntry>>("get-bots")
        assertEquals(listOf("Echo", "Pinned"), bots.map { it.name })
        val echo = bots[0]
        assertEquals("**Hourly check** Echo: [Routine \"Hourly check\", Fri, 06 Nov 2026, 12:00 IST (Asia/Kolkata). The owner started it by hand", echo.lastMessagePreview)
        assertEquals("test-model", echo.modelId)
        assertEquals(now, echo.lastActivityAt)
        assertEquals(now, bots[1].pinnedAt)
    }

    @Test
    fun `a bot parses`() {
        val bot = parsed<Bot>("get-bots-id")
        assertEquals("Echo", bot.name)
        assertEquals("Be brief.", bot.systemPrompt)
        assertEquals("shared", bot.browserProfile)
        assertEquals(1, bot.skillIds.size)
        assertTrue(bot.memoryEnabled)
        assertEquals("prepare", bot.autonomy)
    }

    @Test
    fun `the chat stream snapshot and history pages parse`() {
        val snapshot = parsed<BotStreamEvent.Snapshot>("get-bots-id-stream")
        assertEquals(listOf(MessageRole.User, MessageRole.Assistant, MessageRole.Assistant), snapshot.state.messages.map { it.role })
        assertEquals(listOf("hello", "Echo: hello"), snapshot.state.messages.take(2).map { it.text })
        assertEquals("wire-turn-0002", snapshot.state.messages[0].requestId)
        assertEquals("test-model", snapshot.state.messages[1].model)
        assertEquals(now, snapshot.state.messages[1].createdAt)

        val page = parsed<ChatPage>("get-bots-id-messages")
        assertEquals(listOf("hello", "Echo: hello"), page.messages.map { it.text })
        assertEquals(snapshot.state.messages[0].id, page.messages[0].id)
    }

    @Test
    fun `memory pages parse`() {
        val pages = parsed<MemoryPages>("get-memory-pages")
        assertEquals(listOf("USER.md"), pages.ownerPages.map { it.path })
        assertEquals("- Prefers window seats", pages.ownerPages[0].content)
        assertEquals("owner", pages.ownerPages[0].scope)
        assertEquals(1800, pages.limits.userMd)
        assertEquals(now, pages.ownerPages[0].createdAt)
    }

    @Test
    fun `models and capabilities parse`() {
        val models = parsed<ModelsResponse>("get-models")
        assertEquals(listOf("test-model", "test-model-2"), models.models.map { it.id })
        assertEquals("Test Model", models.models[0].name)
        assertEquals("test-model", models.defaultModelId)
        assertTrue(models.canAnswer)

        val capabilities = parsed<List<Capability>>("get-capabilities")
        val questions = capabilities.first { it.id == "questions" }
        assertEquals("Questions", questions.name)
        val askOwner = questions.tools.first { it.name == "ask_owner" }
        assertEquals("Asked you questions", askOwner.label)
        assertEquals("ask you questions", askOwner.askLabel)
        assertTrue(capabilities.first { it.id == "tasks" }.tools.first { it.name == "delete_task" }.askOnly)
    }

    @Test
    fun `routines and their runs parse`() {
        val routine = parsed<List<Routine>>("get-routines").single()
        assertEquals("Hourly check", routine.name)
        assertEquals("Echo", routine.botName)
        assertEquals(Schedule.Interval(60), routine.schedule)
        assertEquals("Every hour", routine.scheduleDescription)
        assertEquals("scheduled", routine.state)
        assertEquals(now + 3_600_000L, routine.nextRunAt)

        val run = parsed<List<RoutineRun>>("get-routines-id-runs").single()
        assertEquals(routine.id, run.routineId)
        assertEquals("delivered", run.status)
        assertEquals("manual", run.trigger)
        assertEquals(now, run.finishedAt)
        assertTrue(run.output.orEmpty().contains("Check the weather"))
    }

    @Test
    fun `the artifact library, an artifact and a version parse`() {
        val item = parsed<List<ArtifactListItem>>("get-artifacts").single()
        assertEquals(listOf("Echo", "Trip plan", "trip-plan.md", "markdown", "1"), listOf(item.botName, item.title, item.name, item.kind, item.headSeq.toString()))
        assertEquals(now, item.updatedAt)

        val detail = parsed<ArtifactDetail>("get-bots-id-artifacts-artifactid")
        assertEquals(item.id, detail.id)
        assertEquals(item.botId, detail.botId)
        assertEquals(listOf(ArtifactVersionSummary(1, "create", false)), detail.versions)
        assertEquals(false, detail.binary)

        val version = parsed<ArtifactVersion>("get-bots-id-artifacts-artifactid-versions-seq")
        assertEquals(ArtifactVersion(1, "Trip plan", "# Trip plan\n\n- Pack\n- Fly\n"), version)
    }

    @Test
    fun `tasks, skills and guests parse`() {
        val task = parsed<List<OwnerTask>>("get-tasks").single()
        assertEquals("Book flights", task.title)
        assertEquals("high", task.priority)
        assertEquals("todo", task.status)
        assertEquals("todo", task.state)
        assertEquals("you", task.origin)
        assertEquals(null, task.botName)
        assertEquals(0, task.approvals + task.questions)
        assertEquals(emptyList<Any>(), task.code)
        assertEquals(now, task.createdAt)

        val skill = parsed<List<Skill>>("get-skills").single()
        assertEquals("haiku", skill.name)
        assertEquals("Write in 5-7-5.", skill.body)
        assertEquals(1, skill.botIds.size)

        val guest = parsed<List<Guest>>("get-people").single()
        assertEquals("priya-wire@example.com", guest.email)
        assertEquals("Priya", guest.name)
        assertEquals(2, guest.id)
    }

    @Test
    fun `notification settings parse`() {
        val view = parsed<NotificationSettingsView>("get-notifications-settings")
        assertEquals("pushover", view.settings.deliverTo)
        assertEquals("system.started", view.events.first().event)
        assertEquals("system", view.events.first().category)
        assertTrue(view.events.first().defaultEnabled)
    }

    @Test
    fun `code harnesses, projects and models parse`() {
        val harness = parsed<List<CodeHarness>>("get-code-status").single()
        assertEquals("fake", harness.id)
        assertEquals("Fake", harness.label)
        assertTrue(harness.connected)

        val project = parsed<List<CodeProject>>("get-code-projects").single()
        assertEquals("web", project.name)
        assertEquals("acme/web", project.repo)
        assertEquals("main", project.baseBranch)

        val model = parsed<List<CodeModel>>("get-code-harnesses-id-models").single()
        assertEquals("Model One", model.label)
        assertTrue(model.isDefault && model.ready)
    }

    @Test
    fun `code threads and a thread snapshot parse`() {
        val thread = parsed<List<CodeThreadSummary>>("get-code-threads").single()
        assertEquals("Fix the login callback", thread.title)
        assertEquals("fake", thread.instanceId)
        assertEquals("ta/fix-login", thread.branch)
        assertEquals("done", thread.statusGroup)

        val snapshot = parsed<CodeThreadSnapshot>("get-code-threads-id")
        assertEquals(thread.id, snapshot.thread.id)
        assertEquals(listOf("u1", "k1", "a1"), snapshot.items.map { it.id })
        val tool = snapshot.items[1] as TranscriptItem.Tool
        assertEquals("pnpm test", tool.summary)
        assertEquals(0, tool.exitCode)
        assertEquals("1 passed", tool.output)
        assertEquals("The callback is fixed.", (snapshot.items[2] as TranscriptItem.Assistant).text)
    }

    @Test
    fun `a code thread's event stream parses`() {
        val events = parsed<List<CodeThreadEvent?>>("get-code-threads-id-events")
        val snapshot = events[0] as CodeThreadEvent.Snapshot
        assertEquals(listOf("u1", "k1", "a1"), snapshot.snapshot.items.map { it.id })
        val items = events[1] as CodeThreadEvent.Items
        assertEquals(listOf("a2"), items.items.map { it.id })
        assertEquals(4, items.cursor)
        assertEquals(CodeThreadEvent.Partial("Checking", ""), events[2])
        val state = events[3] as CodeThreadEvent.State
        assertTrue(state.working)
        assertEquals(1200L, state.context?.used)
        assertEquals(200000L, state.context?.max)
    }

    @Test
    fun `the code list stream and thread settings parse`() {
        val events = parsed<List<CodeListEvent?>>("get-code-events")
        assertEquals(CodeListEvent.Status(mapOf("fake" to "connected")), events[0])
        assertEquals(listOf("Fix the login callback"), (events[1] as CodeListEvent.Threads).threads.map { it.title })
        assertEquals(ThreadSettings("model-1", null, null), parsed<ThreadSettings>("post-code-threads-id-settings"))
    }

    @Test
    fun `a thread's pull request parses`() {
        val pulls = parsed<ThreadPulls>("get-code-threads-id-pr")
        assertEquals("ta/fix-login-flow", pulls.branch)
        assertEquals(1, pulls.ahead)
        val pull = pulls.active!!
        assertEquals(1, pull.number)
        assertFalse(pull.draft)
        assertEquals("off", pull.loopStatus)
        assertEquals(listOf("squash", "merge"), pull.mergeMethods)
        assertEquals("failure", pull.checks.single().state)
        assertEquals("carol", pull.reviews.single().author)
        assertEquals(PullThread("T_1", "src/login.ts", 1, "carol", "Why x?"), pull.threads.single())
        assertEquals(1, parsed<ThreadPulls>("post-code-threads-id-publish").active?.number)
    }

    @Test
    fun `PR reviews, their findings, files and conversations parse`() {
        val review = parsed<CodeReview>("get-code-reviews-id")
        assertEquals("acme/web", review.repo)
        assertEquals(7, review.number)
        assertEquals("maria", review.author)
        assertEquals("Retries three times.", review.brief)
        assertEquals(listOf("Name it"), review.openFindings.map { it.title })
        assertEquals(now, review.updatedAt)
        assertEquals(listOf(review.id), parsed<List<CodeReview>>("get-code-reviews").map { it.id })
        assertEquals(review.id, parsed<CodeReview>("post-code-reviews").id)
        assertEquals(listOf("dismissed"), parsed<List<ReviewFinding>>("post-code-reviews-id-findings-findingid").map { it.state })

        val conversation = parsed<List<PullConversation>>("get-code-reviews-id-threads").single()
        assertEquals("src/retry.ts", conversation.path)
        assertEquals(listOf("Why 3?"), conversation.comments.map { it.body })

        val files = parsed<List<ChangedFile>>("get-code-threads-id-review-files")
        assertEquals(listOf("src/a.ts" to "modified", "src/retry.ts" to "added"), files.map { it.path to it.status })
        assertEquals(false, files[0].binary)
        assertEquals("export const a = 2;\n", parsed<FileContents>("get-code-threads-id-review-file").newContent)
        assertEquals("Why 2?", parsed<List<ReviewDraft>>("get-code-threads-id-review-drafts-github").single().body)
    }

    @Test
    fun `live views, their tickets and terminal tabs parse`() {
        val browser = parsed<LiveStatus>("get-bots-id-browser")
        assertTrue(browser.configured && browser.viewable)
        assertEquals(2.0, browser.scale)
        assertEquals(1280, parsed<LiveStatus>("get-bots-id-computer").width)
        val browsers = parsed<LiveProfileList>("get-browser")
        assertTrue(browsers.available)
        assertEquals(listOf("Echo", "Pinned"), browsers.profiles.single().botNames)
        assertEquals(800, parsed<LiveProfileList>("get-computer").height)
        val ticket = parsed<VncTicket>("post-bots-id-browser-vnc-ticket")
        assertTrue(ticket.path.endsWith("/browser/vnc?ticket=<ticket>"))
        assertEquals(2.0, ticket.scale, 0.0)

        val tabs = parsed<TerminalList>("get-terminal-sessions")
        assertEquals("ready", tabs.status)
        assertEquals(listOf("ta-term-1"), tabs.tabs.map { it.name })
        assertEquals(now, tabs.tabs[0].createdAt)
        assertEquals("ta-term-2", parsed<TerminalTab>("post-terminal-sessions").name)
    }

    @Test
    fun `the vault, a step-up and a revealed value parse`() {
        val overview = parsed<VaultOverview>("get-vault")
        assertTrue(overview.canCreate)
        val item = overview.items.single()
        assertEquals("bank", item.handle)
        assertEquals(null, item.bots)
        assertEquals(listOf("https://bank.example.com"), item.origins)
        assertEquals(setOf("login", "card", "identity", "api_key"), overview.kindDefaults.keys)
        assertEquals(item, parsed<VaultItem>("post-vault-items"))

        val detail = parsed<VaultItemDetail>("get-vault-items-handle")
        assertEquals(listOf("username", "password"), detail.fields)
        assertTrue(detail.canReveal)
        assertEquals("created", detail.events.single().outcome)
        assertEquals("hunter2", parsed<String>("post-vault-items-handle-reveal"))
        assertEquals(StepUpToken("<token>", 1793946900000L), parsed<StepUpToken>("post-vault-step-up"))
    }

    @Test
    fun `connections parse`() {
        val connection = parsed<List<Connection>>("get-connections").single()
        assertEquals("Docs", connection.name)
        assertEquals("connecting", connection.status)
        assertTrue(connection.allBots)
        val tool = connection.tools.single()
        assertEquals("mcp__docs__search" to "Search", tool.name to tool.label)
        assertTrue(tool.readOnly && tool.enabled)
        assertEquals(connection, parsed<Connection>("get-connections-id"))
    }

    @Test
    fun `uploads, the events feed and Pushover status parse`() {
        val ref = parsed<AttachmentRef>("post-uploads")
        assertEquals("notes.txt", ref.name)
        assertEquals(19L, ref.size)
        val text = parsed<UploadText>("get-uploads-id-text")
        assertEquals("Pack the passports.", text.text)
        assertEquals(emptyList<List<String>>(), text.rows)
        assertEquals(FeedEvent.BusySnapshot(emptySet()), parsed<FeedEvent>("get-events"))
        val pushover = parsed<PushoverStatus>("get-notifications-status")
        assertEquals("not_configured", pushover.state)
        assertEquals(listOf("PUSHOVER_API_TOKEN", "PUSHOVER_USER_KEY"), pushover.requiredEnv)
    }

    @Test
    fun `the served routes list parses`() {
        val routes = parsed<List<Pair<String, String>>>("endpoints")
        assertTrue("GET" to "/api/v1/code/threads/:id/events" in routes)
    }

    private companion object {
        fun obj(parse: (JSONObject) -> Any?): (Any) -> Any? = { parse(it as JSONObject) }

        fun list(parse: (JSONObject) -> Any?): (Any) -> Any? = { (it as JSONArray).mapObjects(parse) }

        val NOT_READ_BY_THE_APP: (Any) -> Any? = { null }

        val PARSERS: Map<String, (Any) -> Any?> = mapOf(
            "endpoints" to list { it.string("method") to it.string("path") },
            "get-auth-me" to obj(SessionUser::from),
            "get-artifacts" to list(ArtifactListItem::from),
            "get-bots-id-artifacts-artifactid" to obj(ArtifactDetail::from),
            "get-bots-id-artifacts-artifactid-versions-seq" to obj(ArtifactVersion::from),
            "get-bots" to list(BotListEntry::from),
            "get-bots-id" to obj(Bot::from),
            "get-bots-id-chats" to NOT_READ_BY_THE_APP,
            "get-bots-id-chats-chatid" to NOT_READ_BY_THE_APP,
            "get-memory-pages" to obj(MemoryPages::from),
            "get-bots-id-messages" to obj(ChatPage::from),
            "get-bots-id-stream" to obj(BotStreamEvent::from),
            "get-capabilities" to obj { it.arr("capabilities").mapObjects(Capability::from) },
            "get-code-harnesses-id-models" to list(CodeModel::from),
            "get-code-projects" to list(CodeProject::from),
            "get-code-status" to obj { it.arr("harnesses").mapObjects(CodeHarness::from) },
            "get-code-threads" to list(CodeThreadSummary::from),
            "get-code-threads-id" to obj(CodeThreadSnapshot::from),
            "get-code-threads-id-events" to list(CodeThreadEvent::from),
            "get-models" to obj(ModelsResponse::from),
            "get-notifications-settings" to obj(NotificationSettingsView::from),
            "get-people" to obj { it.arr("guests").mapObjects(Guest::from) },
            "get-routines" to list(Routine::from),
            "get-routines-id-runs" to obj { it.arr("runs").mapObjects(RoutineRun::from) },
            "get-skills" to list(Skill::from),
            "get-tasks" to list(OwnerTask::from),
            "get-bots-id-browser" to obj(LiveStatus::from),
            "get-bots-id-computer" to obj(LiveStatus::from),
            "get-browser" to obj(LiveProfileList::from),
            "get-code-events" to list(CodeListEvent::from),
            "get-connections" to list(Connection::from),
            "get-connections-id" to obj(Connection::from),
            "get-code-reviews" to list(CodeReview::from),
            "get-code-reviews-id" to obj(CodeReview::from),
            "get-code-reviews-id-threads" to obj { it.arr("threads").mapObjects(PullConversation::from) },
            "get-code-threads-id-pr" to obj(ThreadPulls::from),
            "get-code-threads-id-review-drafts-github" to list(ReviewDraft::from),
            "get-code-threads-id-review-file" to obj(FileContents::from),
            "get-code-threads-id-review-files" to list(ChangedFile::from),
            "get-computer" to obj(LiveProfileList::from),
            "get-events" to obj(FeedEvent::from),
            "get-notifications-status" to obj(PushoverStatus::from),
            "get-terminal-sessions" to obj(TerminalList::from),
            "get-uploads-id-text" to obj(UploadText::from),
            "get-vault" to obj(VaultOverview::from),
            "get-vault-items-handle" to obj(VaultItemDetail::from),
            "post-bots-id-browser-vnc-ticket" to obj(VncTicket::from),
            "post-code-reviews" to obj(CodeReview::from),
            "post-code-reviews-id-findings-findingid" to list(ReviewFinding::from),
            "post-code-threads-id-publish" to obj(ThreadPulls::from),
            "post-code-threads-id-settings" to obj(ThreadSettings::from),
            "post-terminal-sessions" to obj(TerminalTab::from),
            "post-uploads" to obj { AttachmentRef.from(it.objOrNull("ref") ?: JSONObject()) },
            "post-vault-items" to obj(VaultItem::from),
            "post-vault-items-handle-reveal" to obj { it.string("value") },
            "post-vault-step-up" to obj(StepUpToken::from),
        )

        val IGNORED: Map<String, Set<String>> = mapOf(
            "get-auth-me" to setOf("$.createdAt", "$.isAdmin"),
            "get-bots" to setOf("$[].projectId"),
            "get-bots-id" to setOf(
                "$.home", "$.chatStartedAt", "$.connectionCapabilities", "$.createdAt", "$.lastActivityAt", "$.lastMessagePreview",
                "$.memoryCapturedThrough", "$.memoryTidiedAt", "$.projectId", "$.updatedAt",
                "$.autoReview", "$.yoloByDefault", "$.toolPermissions",
            ),
            "get-bots-id-browser" to setOf("$.profile"),
            "get-bots-id-computer" to setOf("$.profile"),
            "get-bots-id-stream" to setOf("$.state.cursor", "$.state.messages[].posted"),
            "get-browser" to setOf("$.browsers[].bots[].id"),
            "get-capabilities" to setOf(
                "$.capabilities[].auto", "$.capabilities[].cataloged", "$.capabilities[].description", "$.capabilities[].kind",
                "$.capabilities[].tools[].allowByDefault", "$.capabilities[].tools[].chatOnly", "$.capabilities[].tools[].description",
                "$.capabilities[].tools[].prepare", "$.capabilities[].tools[].readOnly", "$.capabilities[].tools[].unattendedOnly",
            ),
            "get-code-events" to setOf("$[].threads[].followed", "$[].threads[].nativeId", "$[].threads[].offline", "$[].threads[].role"),
            "get-code-projects" to setOf(
                "$[].chatBotId", "$[].checkoutPath", "$[].createdAt", "$[].defaultModel", "$[].settings", "$[].transport",
            ),
            "get-code-reviews" to setOf(
                "$[].archived", "$[].assistant", "$[].codingThreadId", "$[].fromFork", "$[].projectId", "$[].threadId",
                "$[].worktreeThreadId",
            ),
            "get-code-reviews-id" to setOf(
                "$.archived", "$.assistant", "$.codingThreadId", "$.fromFork", "$.projectId", "$.threadId", "$.worktreeThreadId",
            ),
            "get-code-reviews-id-threads" to setOf("$.headSha", "$.threads[].side"),
            "get-code-status" to setOf(
                "$.harnesses[].capabilities.approvals", "$.harnesses[].capabilities.extras", "$.harnesses[].capabilities.workspace",
                "$.harnesses[].capabilities.threads.changeCwd", "$.harnesses[].capabilities.threads.discover",
                "$.harnesses[].capabilities.threads.search", "$.harnesses[].capabilities.threads.subagents",
                "$.harnesses[].capabilities.turns.compact", "$.harnesses[].commands", "$.harnesses[].ssh",
            ),
            "get-code-threads" to setOf("$[].followed", "$[].nativeId", "$[].offline", "$[].role"),
            "get-code-threads-id" to setOf("$.jobs", "$.thread.nativeId"),
            "get-code-threads-id-events" to setOf("$[].snapshot.jobs", "$[].snapshot.thread.nativeId"),
            "get-code-threads-id-pr" to setOf(
                "$.active.id", "$.active.snapshot.author", "$.active.snapshot.baseRef", "$.active.snapshot.body",
                "$.active.snapshot.checks[].completedAt", "$.active.snapshot.checks[].jobId", "$.active.snapshot.checks[].startedAt",
                "$.active.snapshot.comments", "$.active.snapshot.draft", "$.active.snapshot.fromFork", "$.active.snapshot.headRef",
                "$.active.snapshot.headRepo", "$.active.snapshot.headSha", "$.active.snapshot.id", "$.active.snapshot.maintainerCanModify",
                "$.active.snapshot.number", "$.active.snapshot.queueRemovals", "$.active.snapshot.reviews[].author.association",
                "$.active.snapshot.reviews[].author.type", "$.active.snapshot.reviews[].body", "$.active.snapshot.reviews[].id",
                "$.active.snapshot.reviews[].submittedAt", "$.active.snapshot.state",
                "$.active.snapshot.threads[].comments[].author.association", "$.active.snapshot.threads[].comments[].author.type",
                "$.active.snapshot.threads[].comments[].createdAt", "$.active.snapshot.threads[].comments[].databaseId",
                "$.active.snapshot.threads[].comments[].id", "$.active.snapshot.threads[].outdated", "$.active.snapshot.threads[].side",
                "$.active.snapshot.threads[].startLine", "$.active.snapshot.title", "$.active.snapshot.url", "$.active.syncedAt",
                "$.active.yolo", "$.landed", "$.project.chatBotId", "$.project.checkoutPath", "$.project.createdAt",
                "$.project.defaultModel", "$.project.settings", "$.project.transport", "$.uncommitted",
            ),
            "get-code-threads-id-review-drafts-github" to setOf("$[].createdAt", "$[].quote", "$[].side"),
            "get-code-threads-id-review-file" to setOf("$.hash"),
            "get-computer" to setOf("$.desktops[].bots[].id"),
            "get-connections" to setOf("$[].createdAt", "$[].hasSecret", "$[].headerName", "$[].secretRef", "$[].slug", "$[].transport"),
            "get-connections-id" to setOf("$.createdAt", "$.hasSecret", "$.headerName", "$.secretRef", "$.slug", "$.transport"),
            "get-models" to setOf(
                "$.models[].available", "$.models[].contextWindow", "$.models[].enabled", "$.models[].engine", "$.models[].maxOutputTokens",
                "$.models[].providerId", "$.models[].providerKind", "$.models[].providerName", "$.models[].reasoning", "$.models[].type",
                "$.models[].upstreamId", "$.models[].vision", "$.providers",
            ),
            "get-notifications-settings" to setOf("$.settings.throttle"),
            "get-notifications-status" to setOf("$.channel"),
            "get-people" to setOf("$.guests[].createdAt"),
            "get-routines" to setOf(
                "$[].action", "$[].check", "$[].createdAt", "$[].ends", "$[].hasHook", "$[].lastCheckedAt", "$[].model",
                "$[].progress", "$[].request", "$[].runCount", "$[].timeZone", "$[].tools", "$[].tz", "$[].updatedAt",
            ),
            "get-routines-id-runs" to setOf(
                "$.runs[].conversationId", "$.runs[].requestId", "$.runs[].startedAt", "$.runs[].tokens",
            ),
            "get-skills" to setOf("$[].createdAt", "$[].updatedAt"),
            "get-artifacts" to setOf("$[].slug", "$[].createdAt", "$[].preview"),
            "get-bots-id-artifacts-artifactid" to setOf(
                "$.slug", "$.createdAt", "$.updatedAt", "$.versions[].title", "$.versions[].createdAt",
            ),
            "get-bots-id-artifacts-artifactid-versions-seq" to setOf("$.op", "$.createdAt"),
            "get-tasks" to setOf("$[].updatedAt"),
            "get-uploads-id-text" to setOf("$.format", "$.label"),
            "get-vault" to setOf(
                "$.backends[].capabilities.delete", "$.backends[].capabilities.reveal", "$.backends[].capabilities.update",
                "$.items[].createdAt",
            ),
            "get-vault-items-handle" to setOf(
                "$.capabilities.create", "$.events[].botId", "$.events[].conversationId", "$.events[].handle", "$.events[].id",
                "$.events[].itemId", "$.events[].taskId", "$.item.createdAt",
            ),
            "post-code-reviews" to setOf(
                "$.archived", "$.assistant", "$.codingThreadId", "$.fromFork", "$.projectId", "$.threadId", "$.worktreeThreadId",
            ),
            "post-code-threads-id-publish" to setOf(
                "$.active.id", "$.active.snapshot.author", "$.active.snapshot.baseRef", "$.active.snapshot.body",
                "$.active.snapshot.comments", "$.active.snapshot.draft", "$.active.snapshot.fromFork", "$.active.snapshot.headRef",
                "$.active.snapshot.headRepo", "$.active.snapshot.headSha", "$.active.snapshot.id", "$.active.snapshot.maintainerCanModify",
                "$.active.snapshot.number", "$.active.snapshot.queueRemovals", "$.active.snapshot.state", "$.active.snapshot.title",
                "$.active.snapshot.url", "$.active.syncedAt", "$.active.yolo", "$.landed", "$.project.chatBotId", "$.project.checkoutPath",
                "$.project.createdAt", "$.project.defaultModel", "$.project.settings", "$.project.transport", "$.uncommitted",
            ),
            "post-vault-items" to setOf("$.createdAt"),
            "post-vault-items-handle-reveal" to setOf("$.field"),
        )
    }
}

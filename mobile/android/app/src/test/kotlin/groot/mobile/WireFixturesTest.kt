package groot.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.mobile.data.api.Bot
import groot.mobile.data.api.BotListEntry
import groot.mobile.data.api.BotStreamEvent
import groot.mobile.data.api.Capability
import groot.mobile.data.api.ChatPage
import groot.mobile.data.api.CodeHarness
import groot.mobile.data.api.CodeModel
import groot.mobile.data.api.CodeProject
import groot.mobile.data.api.CodeThreadEvent
import groot.mobile.data.api.CodeThreadSnapshot
import groot.mobile.data.api.CodeThreadSummary
import groot.mobile.data.api.Guest
import groot.mobile.data.api.JsonReadListener
import groot.mobile.data.api.JsonReads
import groot.mobile.data.api.Memory
import groot.mobile.data.api.MessageRole
import groot.mobile.data.api.ModelsResponse
import groot.mobile.data.api.NotificationSettingsView
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.PastChat
import groot.mobile.data.api.PastChatView
import groot.mobile.data.api.Routine
import groot.mobile.data.api.RoutineRun
import groot.mobile.data.api.Schedule
import groot.mobile.data.api.SessionUser
import groot.mobile.data.api.Skill
import groot.mobile.data.api.TranscriptItem
import groot.mobile.data.api.arr
import groot.mobile.data.api.mapObjects
import groot.mobile.data.api.string
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import org.junit.Assert.assertEquals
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
        assertEquals("Echo: hello", echo.lastMessagePreview)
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
    }

    @Test
    fun `the chat stream snapshot and history pages parse`() {
        val snapshot = parsed<BotStreamEvent.Snapshot>("get-bots-id-stream")
        assertEquals(listOf(MessageRole.User, MessageRole.Assistant), snapshot.state.messages.map { it.role })
        assertEquals(listOf("hello", "Echo: hello"), snapshot.state.messages.map { it.text })
        assertEquals("wire-turn-0002", snapshot.state.messages[0].requestId)
        assertEquals("test-model", snapshot.state.messages[1].model)
        assertEquals(now, snapshot.state.messages[1].createdAt)

        val page = parsed<ChatPage>("get-bots-id-messages")
        assertEquals(listOf("hello"), page.messages.map { it.text })
        assertEquals(snapshot.state.messages[0].id, page.messages[0].id)
    }

    @Test
    fun `past chats parse`() {
        val chats = parsed<List<PastChat>>("get-bots-id-chats")
        assertEquals(listOf("first"), chats.map { it.title })
        assertEquals(2, chats[0].messageCount)
        assertEquals(now, chats[0].endedAt)

        val view = parsed<PastChatView>("get-bots-id-chats-chatid")
        assertEquals(chats[0].id, view.chat.id)
        assertEquals(listOf("first", "Echo: first"), view.state.messages.map { it.text })
    }

    @Test
    fun `memories parse`() {
        val memories = parsed<List<Memory>>("get-bots-id-memories")
        assertEquals(listOf("Prefers window seats"), memories.map { it.text })
        assertEquals("preference", memories[0].category)
        assertEquals(now, memories[0].createdAt)
    }

    @Test
    fun `models and capabilities parse`() {
        val models = parsed<ModelsResponse>("get-models")
        assertEquals(listOf("test-model", "test-model-2"), models.models.map { it.id })
        assertEquals("Faux", models.models[0].providerName)
        assertTrue(models.models[0].reasoning)
        assertEquals("test-model", models.defaultModelId)
        assertEquals(2, models.providers.single().modelCount)

        val capabilities = parsed<List<Capability>>("get-capabilities")
        val questions = capabilities.first { it.id == "questions" }
        assertEquals("toolkit", questions.kind)
        assertTrue(questions.tools.first { it.name == "ask_owner" }.readOnly)
        assertTrue(capabilities.first { it.id == "tool-search" }.auto)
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
        assertEquals("succeeded", run.status)
        assertEquals("manual", run.trigger)
        assertEquals(now, run.finishedAt)
        assertTrue(run.output.orEmpty().contains("Check the weather"))
    }

    @Test
    fun `tasks, skills and guests parse`() {
        val task = parsed<List<OwnerTask>>("get-tasks").single()
        assertEquals("Book flights", task.title)
        assertEquals("high", task.priority)
        assertEquals("todo", task.status)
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
    fun `the served routes list parses`() {
        val routes = parsed<List<Pair<String, String>>>("endpoints")
        assertTrue("GET" to "/api/v1/code/threads/:id/events" in routes)
    }

    private companion object {
        fun obj(parse: (JSONObject) -> Any?): (Any) -> Any? = { parse(it as JSONObject) }

        fun list(parse: (JSONObject) -> Any?): (Any) -> Any? = { (it as JSONArray).mapObjects(parse) }

        val PARSERS: Map<String, (Any) -> Any?> = mapOf(
            "endpoints" to list { it.string("method") to it.string("path") },
            "get-auth-me" to obj(SessionUser::from),
            "get-bots" to list(BotListEntry::from),
            "get-bots-id" to obj(Bot::from),
            "get-bots-id-chats" to obj { it.arr("chats").mapObjects(PastChat::from) },
            "get-bots-id-chats-chatid" to obj(PastChatView::from),
            "get-bots-id-memories" to obj { it.arr("memories").mapObjects(Memory::from) },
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
        )

        val IGNORED: Map<String, Set<String>> = mapOf(
            "get-auth-me" to setOf("$.createdAt", "$.isAdmin"),
            "get-bots" to setOf("$[].projectId"),
            "get-bots-id" to setOf(
                "$.chatStartedAt", "$.connectionCapabilities", "$.createdAt", "$.lastActivityAt", "$.lastMessagePreview",
                "$.memoryCapturedThrough", "$.memoryTidiedAt", "$.projectId", "$.updatedAt",
            ),
            "get-bots-id-chats-chatid" to setOf("$.state.cursor"),
            "get-bots-id-memories" to setOf(
                "$.memories[].supersededAt", "$.memories[].supersededById", "$.memories[].until", "$.memories[].updatedAt",
            ),
            "get-bots-id-stream" to setOf("$.state.cursor"),
            "get-capabilities" to setOf("$.capabilities[].tools[].chatOnly"),
            "get-code-projects" to setOf(
                "$[].chatBotId", "$[].checkoutPath", "$[].createdAt", "$[].defaultModel", "$[].settings", "$[].transport",
            ),
            "get-code-status" to setOf(
                "$.harnesses[].capabilities.approvals", "$.harnesses[].capabilities.extras", "$.harnesses[].capabilities.workspace",
                "$.harnesses[].capabilities.threads.changeCwd", "$.harnesses[].capabilities.threads.discover",
                "$.harnesses[].capabilities.threads.search", "$.harnesses[].capabilities.threads.subagents",
                "$.harnesses[].capabilities.turns.compact", "$.harnesses[].commands", "$.harnesses[].ssh",
            ),
            "get-code-threads" to setOf("$[].followed", "$[].nativeId", "$[].offline", "$[].role"),
            "get-code-threads-id" to setOf("$.jobs", "$.thread.nativeId"),
            "get-code-threads-id-events" to setOf("$[].snapshot.jobs", "$[].snapshot.thread.nativeId"),
            "get-models" to setOf(
                "$.models[].contextWindow", "$.models[].engine", "$.models[].maxOutputTokens",
                "$.models[].providerId", "$.models[].providerKind", "$.models[].type",
            ),
            "get-notifications-settings" to setOf("$.settings.throttle"),
            "get-people" to setOf("$.guests[].createdAt"),
            "get-routines" to setOf("$[].createdAt", "$[].hasHook", "$[].messageRate", "$[].progress", "$[].updatedAt"),
            "get-routines-id-runs" to setOf(
                "$.runs[].conversationId", "$.runs[].messages", "$.runs[].requestId",
                "$.runs[].startedAt", "$.runs[].submittedAt", "$.runs[].tokens",
            ),
            "get-skills" to setOf("$[].createdAt", "$[].updatedAt"),
            "get-tasks" to setOf("$[].updatedAt"),
        )
    }
}

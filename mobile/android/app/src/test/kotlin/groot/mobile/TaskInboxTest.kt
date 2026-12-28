package groot.mobile

import groot.mobile.data.api.BotDraft
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.TaskBotRef
import groot.mobile.data.api.CodeHandoff
import groot.mobile.data.api.HandoffCard
import groot.mobile.data.api.ToolCall
import groot.mobile.data.chat.ToolCard
import groot.mobile.data.chat.viewOf
import groot.mobile.data.api.HandoffPullRequest
import groot.mobile.data.api.HandoffThread
import groot.mobile.data.api.TaskHandOver
import groot.mobile.data.api.TaskThread
import groot.mobile.data.api.TaskOrigin
import groot.mobile.data.api.AskKind
import groot.mobile.data.api.OutsideAsk
import groot.mobile.data.api.OutsideAskKind
import groot.mobile.data.api.TaskAsk
import groot.mobile.data.api.TaskHome
import groot.mobile.data.api.TaskPhase
import groot.mobile.data.api.TaskWait
import groot.mobile.data.tasks.AUTONOMY_LEVELS
import groot.mobile.data.tasks.handoffStatusLabel
import groot.mobile.data.tasks.replyHint
import groot.mobile.data.tasks.handedLine
import groot.mobile.data.tasks.AskItem
import groot.mobile.data.tasks.homeLists
import groot.mobile.data.tasks.itemWho
import groot.mobile.data.tasks.needsYouCount
import groot.mobile.data.tasks.nextWake
import groot.mobile.data.tasks.outsideLink
import groot.mobile.data.tasks.quietLine
import groot.mobile.data.tasks.snoozeChoices
import groot.mobile.data.tasks.tomorrowDue
import groot.mobile.data.tasks.originLine
import groot.mobile.data.tasks.taskLine
import org.json.JSONObject
import org.junit.Assert.assertEquals
import java.time.Instant
import java.time.ZoneId
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

@RunWith(AndroidJUnit4::class)
class TaskInboxTest {
    private val handed = """
        {"id":"t9","title":"Rework billing","description":"","status":"in_progress","priority":"medium",
         "dueAt":null,"completedAt":null,"createdAt":"2026-10-01T00:00:00.000Z","updatedAt":"2026-10-01T00:00:00.000Z",
         "bot":{"id":"b1","name":"Website"},"conversationId":"7","origin":"suggestion","phase":"running",
         "ask":{"kind":"approve","since":"2026-10-02T00:00:00.000Z","summary":"1 approval and 2 questions waiting for you"},
         "unread":true,"snoozedUntil":"2026-10-03T09:00:00.000Z",
         "result":null,"trouble":null,"waitingFor":null,"closeProposed":true,"waits":{"approvals":1,"questions":2},
         "code":[{"id":"h1","title":"Rework billing","repo":"acme/web","status":"needs_user","summary":"Split the invoice page.",
                  "question":"Approve the migration?","threads":[{"link":"t3://thread/42","threadId":"42"}],
                  "pullRequests":[{"url":"https://github.com/acme/web/pull/7","state":"draft"}],"bot":{"id":"b1","name":"Website"},
                  "conversationId":"7","inTask":true,"createdAt":"2026-10-01T00:00:00.000Z","updatedAt":"2026-10-02T00:00:00.000Z"}]}
    """.trimIndent()

    @Test
    fun `a handed task parses with its bot, waits and code`() {
        val task = OwnerTask.from(JSONObject(handed))

        assertEquals("b1", task.botId)
        assertEquals("Website", task.botName)
        assertEquals(TaskPhase.Running, task.phase)
        assertEquals(TaskAsk(AskKind.Approve, 1790899200000L, "1 approval and 2 questions waiting for you"), task.ask)
        assertEquals(true, task.unread)
        assertEquals(1791018000000L, task.snoozedUntil)
        assertEquals(1790812800000L, task.updatedAt)
        assertEquals(TaskOrigin.Suggestion, task.origin)
        assertEquals(1, task.approvals)
        assertEquals(2, task.questions)
        assertEquals(true, task.closeProposed)
        assertEquals("7", task.conversationId)
        assertEquals(
            listOf(
                CodeHandoff(
                    id = "h1",
                    title = "Rework billing",
                    repo = "acme/web",
                    status = "needs_user",
                    summary = "Split the invoice page.",
                    question = "Approve the migration?",
                    threads = listOf(HandoffThread("t3://thread/42", "42")),
                    pullRequests = listOf(HandoffPullRequest("https://github.com/acme/web/pull/7", "draft")),
                    botId = "b1",
                    botName = "Website",
                    conversationId = "7",
                    inTask = true,
                    createdAt = 1790812800000L,
                    updatedAt = 1790899200000L,
                ),
            ),
            task.code,
        )
    }

    @Test
    fun `a hand-off's status reads as what T3 Code is doing`() {
        assertEquals(
            listOf("Sending", "Not sent", "Working", "Needs you", "Done", "Failed", "Stopping", "Stopped"),
            listOf("starting", "unsent", "running", "needs_user", "done", "failed", "stopping", "stopped").map(::handoffStatusLabel),
        )
    }

    @Test
    fun `the reply box says what a reply does`() {
        val task = OwnerTask.from(JSONObject(handed))
        val wentWrong = task.copy(conversationId = null, trouble = "The disk is full.")

        assertEquals("Reply on this task", replyHint(task))
        assertEquals("Tell Website what to do about it", replyHint(wentWrong))
        assertEquals("Reply to reopen it with Website", replyHint(task.copy(status = "done")))
    }

    @Test
    fun `a hand-over and a thread parse`() {
        val handOver = TaskHandOver.from(JSONObject("""{"task":$handed,"routed":"matched","alternative":{"id":"b2","name":"Docs"}}"""))
        assertEquals("matched", handOver.routed)
        assertEquals(TaskBotRef("b2", "Docs"), handOver.alternative)
        assertEquals(null, TaskHandOver.from(JSONObject("""{"task":$handed,"routed":"chosen","alternative":null}""")).alternative)
        assertEquals("t9", handOver.task.id)

        val thread = TaskThread.from(
            JSONObject(
                """
                {"messages":[{"id":"m1","role":"user","text":"Book my flight","createdAt":1,"failed":false,"tools":[]},
                             {"id":"m2","role":"assistant","text":"I found a fare.","createdAt":2,"failed":false,"tools":["web_search"]},
                             {"id":"m3","role":"assistant","text":"","status":"error","error":"Rate limited","createdAt":3,"failed":true,"tools":[]}],
                 "waits":[{"kind":"approval","taskId":4,"tool":"pay_invoice","preview":"{\"amount\":120}"},
                          {"kind":"question","taskId":5,"questions":[{"question":"Which seat?","options":[{"label":"Aisle"},{"label":"Window"}]}]}],
                 "busy":true}
                """.trimIndent(),
            ),
        )
        assertEquals(listOf(true, false, false), thread.messages.map { it.fromOwner })
        assertEquals("Rate limited", thread.messages[2].text)
        assertEquals(listOf("web_search"), thread.messages[1].tools)
        assertEquals(TaskWait.Approval(4, "pay_invoice", "{\"amount\":120}"), thread.waits[0])
        val question = thread.waits[1] as TaskWait.Question
        assertEquals(5, question.taskId)
        assertEquals("Which seat?", question.questions.single().question)
        assertEquals(listOf("Aisle", "Window"), question.questions.single().options.map { it.label })
        assertEquals(true, thread.busy)
    }

    @Test
    fun `GET tasks parses into tasks, asks from outside any task and the server's count`() {
        val home = TaskHome.from(
            JSONObject(
                """
                {"tasks":[$handed],"needsYou":3,"asks":[
                  {"key":"chat:b2","kind":"chat","title":"Docs","bot":{"id":"b2","name":"Docs"},"snoozedUntil":null,
                   "ask":{"kind":"answer","since":"2026-10-01T00:00:00.000Z","summary":"Which tone?"}},
                  {"key":"t3code:sign_in","kind":"t3code_sign_in","title":"T3 Code","bot":null,"snoozedUntil":null,
                   "ask":{"kind":"sign_in","since":"2026-10-01T00:00:00.000Z","summary":"Sign in to T3 Code again."}},
                  {"key":"mail:1","kind":"mail","title":"A letter","bot":null,"snoozedUntil":null,
                   "ask":{"kind":"sign","since":"2026-10-01T00:00:00.000Z","summary":"Sign it"}}]}
                """.trimIndent(),
            ),
        )

        assertEquals(3, home.needsYou)
        assertEquals(listOf("t9"), home.tasks.map { it.id })
        assertEquals(listOf(OutsideAskKind.Chat, OutsideAskKind.SignIn, OutsideAskKind.Unknown), home.asks.map { it.kind })
        assertEquals(listOf(AskKind.Answer, AskKind.SignIn, AskKind.Unknown), home.asks.map { it.ask.kind })
        assertEquals(listOf("Docs", "Settings", ""), home.asks.map { itemWho(AskItem.Outside(it)) })
        assertEquals(listOf("/chats/b2", "/settings/mcp", null), home.asks.map(::outsideLink))
    }

    @Test
    fun `Home sorts the server's answer into the ask queue, Later, updates, running, ideas, done and to-dos`() {
        val lists = homeLists(sampleHome)

        assertEquals(listOf("task:t4"), lists.queue.map { it.key })
        assertEquals(emptyList<Any>(), lists.later)
        assertEquals(listOf("t8"), lists.updates.map { it.id })
        assertEquals(listOf("Book the flight to Lisbon", "Get the March invoice"), lists.running.map { it.title })
        assertEquals(listOf("Draft the launch post"), lists.ideas.map { it.title })
        assertEquals(listOf("Pay the electricity bill"), lists.done.map { it.title })
        assertEquals(
            listOf("Renew the passport before the Singapore trip", "Send the Q3 invoice to Acme", "Book a table for Saturday dinner", "Read the paper Researcher summarised"),
            lists.todos.map { it.title },
        )
        assertEquals(1, needsYouCount(sampleHome, lists, onlyBot = null))
    }

    @Test
    fun `a snoozed ask waits under Later and leaves the queue, and the count is the server's`() {
        val snoozed = handedTask("a1", "Reply to Priya", phase = "running", ask = ask("answer", "Which day?")).copy(snoozedUntil = FIXED_NOW + 3_600_000)
        val asking = handedTask("a2", "Pay the gym", phase = "failed", ask = ask("fix", "The card was refused.", minutesAgo = 30))
        val chat = OutsideAsk("chat:b2", OutsideAskKind.Chat, "Docs", ask("answer", "Which tone?", minutesAgo = 10), snoozedUntil = null)
        val home = TaskHome(listOf(snoozed, asking), listOf(chat), needsYou = 2)

        val lists = homeLists(home)

        assertEquals(listOf("task:a2", "chat:b2"), lists.queue.map { it.key })
        assertEquals(listOf("task:a1"), lists.later.map { it.key })
        assertEquals(emptyList<Any>(), lists.running)
        assertEquals(2, needsYouCount(home, lists, onlyBot = null))
        assertEquals(1, needsYouCount(home, homeLists(home, onlyBot = "b1"), onlyBot = "b1"))
        assertEquals(3_600_000L, nextWake(home, FIXED_NOW))
        assertEquals(null, nextWake(TaskHome(listOf(asking)), FIXED_NOW))
    }

    @Test
    fun `an unread update sits above a read one, and a to-do a bot added stays a to-do`() {
        val read = handedTask("r1", "Read report", phase = "reported", result = "Old news").copy(updatedAt = FIXED_NOW)
        val fresh = handedTask("r2", "Fresh report", phase = "reported", result = "New", unread = true).copy(updatedAt = FIXED_NOW - 60_000)
        val watch = handedTask("w1", "Watch the inbox", phase = "waiting", origin = "watch", unread = true)
        val added = handedTask("b1", "Call the dentist", phase = "todo", origin = "bot").copy(conversationId = null)

        val lists = homeLists(home(read, fresh, watch, added))

        assertEquals(listOf("r2", "w1", "r1"), lists.updates.map { it.id })
        assertEquals(emptyList<Any>(), lists.running)
        assertEquals(listOf("b1"), lists.todos.map { it.id })
        assertEquals("Added by Travel", originLine(added))
    }

    @Test
    fun `a quiet Home says what is still going on`() {
        assertEquals("Every loop is closed. Hand something over below.", quietLine(0, 0))
        assertEquals("2 running · 1 new update. A card shows here when only you can move something on.", quietLine(2, 1))
    }

    @Test
    fun `Later offers the web's times, and Tomorrow on a due to-do means the end of tomorrow`() {
        val zone = ZoneId.of("Asia/Kolkata")
        val at = { text: String -> Instant.parse(text).toEpochMilli() }
        val wednesdayMorning = at("2026-12-23T04:30:00Z")

        assertEquals(
            listOf(
                "In an hour" to at("2026-12-23T05:30:00Z"),
                "This evening" to at("2026-12-23T12:30:00Z"),
                "Tomorrow" to at("2026-12-24T03:30:00Z"),
                "Next week" to at("2026-12-28T03:30:00Z"),
            ),
            snoozeChoices(wednesdayMorning, zone).map { it.label to it.until },
        )
        assertEquals(listOf("In an hour", "Tomorrow", "Next week"), snoozeChoices(at("2026-12-27T13:00:00Z"), zone).map { it.label })
        assertEquals(at("2026-12-28T03:30:00Z"), snoozeChoices(at("2026-12-27T13:00:00Z"), zone).last().until)
        assertEquals(at("2026-12-24T18:29:00Z"), tomorrowDue(wednesdayMorning, zone))
    }

    @Test
    fun `a row says what its task is doing, or what it asks`() {
        val line = { id: String -> taskLine(sampleTasks.first { it.id == id && it.botId != null }) }

        assertEquals("Approve: pay_invoice", line("t4"))
        assertEquals("You asked for it last week.", line("t5"))
        assertEquals("Travel is working on it", line("t6"))
        assertEquals("Waiting on Priya to send it", line("t7"))
        assertEquals("The 14 inch one is the best fit.", line("t8"))
        val handedOff = OwnerTask.from(JSONObject(handed)).copy(ask = null)
        val running = handedOff.copy(phase = TaskPhase.Running, code = handedOff.code.map { it.copy(status = "running", question = null) })
        assertEquals("T3 Code: Rework billing", taskLine(running))
        assertEquals("Website is working on it", taskLine(running.copy(code = running.code.map { it.copy(status = "done") })))
        assertEquals("Unknown, update the app", taskLine(running.copy(phase = TaskPhase.of("snoozed"))))
    }

    @Test
    fun `a task says where it came from, and a hand-over says who took it`() {
        val from = { origin: String -> originLine(handedTask("t1", "T", phase = "running", origin = origin)) }

        assertEquals("Started by you", from("you"))
        assertEquals("Suggested by Travel", from("suggestion"))
        assertEquals("A watch you set", from("watch"))
        assertEquals("Added by Travel", from("bot"))
        assertEquals("Started by a schedule", from("schedule"))
        assertEquals("Handed to Travel", handedLine("Travel", "chosen"))
        assertEquals("Handed to Travel, the closest match", handedLine("Travel", "matched"))
        assertEquals("Handed to Chief, your default bot", handedLine("Chief", "default"))
        assertEquals("Handed to Chief, who takes most of your work", handedLine("Chief", "usual"))
    }

    @Test
    fun `the bot editor offers the server's four levels and saves the pick`() {
        assertEquals(listOf("ask", "look", "prepare", "act"), AUTONOMY_LEVELS.map { it.key })
        assertEquals("act", BotDraft(autonomy = "act").toJson().getString("autonomy"))
        assertEquals(false, BotDraft(name = "A").toJson().has("autonomy"))
    }

    @Test
    fun `work handed to T3 Code parses as a hand-off card with its title and repo`() {
        val call = ToolCall.from(
            JSONObject("""{"id":"c1","name":"code_start","args":{},"status":"done","code":{"id":"h1","title":"Rework billing","repo":"acme/web"}}"""),
        )
        assertEquals(HandoffCard("h1", "Rework billing", "acme/web"), call.code)
        assertEquals(ToolCard.CodeHandoff, viewOf(call).card)
        val noRepo = ToolCall.from(JSONObject("""{"id":"c2","name":"code_start","args":{},"status":"done","code":{"id":"h2","title":"Fix CI","repo":null}}"""))
        assertEquals(HandoffCard("h2", "Fix CI", null), noRepo.code)
    }
}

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
import groot.mobile.data.api.TaskState
import groot.mobile.data.api.TaskWait
import groot.mobile.data.tasks.AUTONOMY_LEVELS
import groot.mobile.data.tasks.handoffStatusLabel
import groot.mobile.data.tasks.replyHint
import groot.mobile.data.tasks.handedLine
import groot.mobile.data.tasks.needsYouCount
import groot.mobile.data.tasks.originLine
import groot.mobile.data.tasks.taskLine
import groot.mobile.data.tasks.taskSections
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

@RunWith(AndroidJUnit4::class)
class TaskInboxTest {
    private val handed = """
        {"id":"t9","title":"Rework billing","description":"","status":"in_progress","priority":"medium",
         "dueAt":null,"completedAt":null,"createdAt":"2026-10-01T00:00:00.000Z","updatedAt":"2026-10-01T00:00:00.000Z",
         "bot":{"id":"b1","name":"Website"},"conversationId":"7","origin":"suggestion","state":"needs_you",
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
        assertEquals(TaskState.NeedsYou, task.state)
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
    fun `open work is grouped by what it needs, most urgent first`() {
        val sections = taskSections(sampleTasks)

        assertEquals(listOf("Needs you", "Ready for review", "Working", "Waiting", "Suggested", "To do"), sections.map { it.label })
        assertEquals(listOf("t4"), sections.first().tasks.map { it.id })
        assertEquals(1, needsYouCount(sampleTasks))
        assertEquals(emptyList<Any>(), taskSections(listOf(task("d1", "Old", status = "done"))))
    }

    @Test
    fun `a row says what its task is waiting on`() {
        val line = { id: String -> taskLine(sampleTasks.first { it.id == id }) }

        assertEquals("1 approval waiting for you", line("t4"))
        assertEquals("You asked for it last week.", line("t5"))
        assertEquals("Travel is working on it", line("t6"))
        assertEquals("Waiting on Priya to send it", line("t7"))
        assertEquals("The 14 inch one is the best fit.", line("t8"))
        val handedOff = OwnerTask.from(JSONObject(handed)).copy(approvals = 0, questions = 0)
        assertEquals("Approve the migration?", taskLine(handedOff))
        val running = handedOff.copy(state = TaskState.Working, code = handedOff.code.map { it.copy(status = "running", question = null) })
        assertEquals("T3 Code: Rework billing", taskLine(running))
        assertEquals("Website is working on it", taskLine(running.copy(code = running.code.map { it.copy(status = "done") })))
    }

    @Test
    fun `a task says where it came from, and a hand-over says who took it`() {
        val from = { origin: String -> originLine(handedTask("t1", "T", state = "working", origin = origin)) }

        assertEquals("Started by you", from("you"))
        assertEquals("Suggested by Travel", from("suggestion"))
        assertEquals("A watch you set", from("watch"))
        assertEquals("Found by a watch", from("bot"))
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

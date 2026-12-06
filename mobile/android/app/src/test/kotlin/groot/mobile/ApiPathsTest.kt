package groot.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.mobile.data.api.ApiClient
import groot.mobile.data.api.ApiSession
import groot.mobile.data.api.BotDraft
import groot.mobile.data.api.CodeApi
import groot.mobile.data.api.NotificationPrefs
import groot.mobile.data.api.OwnerAnswer
import groot.mobile.data.api.PushDeviceBody
import groot.mobile.data.api.ReviewVerdict
import groot.mobile.data.api.Schedule
import groot.mobile.data.api.TinyAgentsApi
import groot.mobile.data.code.RewindPoint
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayInputStream
import java.lang.reflect.Modifier
import java.util.Collections

@RunWith(AndroidJUnit4::class)
class ApiPathsTest {
    private data class Sent(val method: String, val path: String)

    private val sent: MutableList<Sent> = Collections.synchronizedList(mutableListOf())

    private val recorder = Interceptor { chain ->
        val request = chain.request()
        sent.add(Sent(request.method, request.url.encodedPath))
        val stream = request.header("Accept") == "text/event-stream"
        Response.Builder()
            .request(request)
            .protocol(Protocol.HTTP_1_1)
            .code(if (stream) 403 else 200)
            .message(if (stream) "Forbidden" else "OK")
            .body("""{"success":true,"data":null}""".toResponseBody("application/json".toMediaType()))
            .build()
    }

    private val session = object : ApiSession {
        override val serverUrl = "http://wire.test"
        override val token = "token"
        override fun onSessionInvalid() {}
    }

    private val client = ApiClient(session, OkHttpClient.Builder().addInterceptor(recorder).build())
    private val api = TinyAgentsApi(client)
    private val code = CodeApi(client)

    private val calls = mutableMapOf<String, List<Sent>>()

    private suspend fun call(name: String, block: suspend () -> Any?) {
        val before = sent.size
        runCatching { block() }
        calls[name] = calls[name].orEmpty() + sent.subList(before, sent.size).toList()
    }

    private suspend fun everyCall() {
        val id = "id1"
        val surfaces = listOf("browser", "computer")
        call("needsSetup") { api.needsSetup() }
        call("login") { api.login("a@example.com", "pw") }
        call("setup") { api.setup("a@example.com", "pw", "A") }
        call("me") { api.me() }
        call("logout") { api.logout() }
        call("isGuest") { api.isGuest() }
        call("bots") { api.bots() }
        call("bot") { api.bot(id) }
        call("createBot") { api.createBot(BotDraft(name = "A")) }
        call("updateBot") { api.updateBot(id, BotDraft(name = "A")) }
        call("deleteBot") { api.deleteBot(id) }
        call("pinBot") { api.pinBot(id, true) }
        call("markRead") { api.markRead(id) }
        call("models") { api.models() }
        call("capabilities") { api.capabilities() }
        call("botStream") { api.botStream(id).toList() }
        call("eventsFeed") { api.eventsFeed().toList() }
        call("sendMessage") { api.sendMessage(id, "r1", "hi") }
        call("withdrawMessage") { api.withdrawMessage(id, "r1") }
        call("history") { api.history(id, "e1") }
        call("abort") { api.abort(id) }
        call("resetChat") { api.resetChat(id) }
        call("decideApproval") { api.decideApproval(id, 1, true) }
        call("vapidKey") { api.vapidKey() }
        call("registerPushDevice") { api.registerPushDevice(PushDeviceBody("https://push.test", "p", "a", "fcm", null, null)) }
        call("removePushDevice") { api.removePushDevice(id) }
        call("testPushDevice") { api.testPushDevice(id) }
        call("notificationSettings") { api.notificationSettings() }
        call("saveNotificationSettings") { api.saveNotificationSettings(NotificationPrefs.from(JSONObject())) }
        call("pushoverStatus") { api.pushoverStatus() }
        call("checkPushover") { api.checkPushover() }
        call("testPushover") { api.testPushover() }
        call("answerQuestions") { api.answerQuestions(id, 1, listOf(OwnerAnswer(listOf("yes")))) }
        call("setYolo") { api.setYolo(id, true) }
        call("pastChats") { api.pastChats(id) }
        call("pastChat") { api.pastChat(id, "c1") }
        call("pastChatHistory") { api.pastChatHistory(id, "c1", "e1") }
        call("continuePastChat") { api.continuePastChat(id, "c1") }
        call("deletePastChat") { api.deletePastChat(id, "c1") }
        call("upload") { api.upload("a.txt", "text/plain", 1) { ByteArrayInputStream(byteArrayOf(1)) } }
        call("uploadContent") { api.uploadContent(id).close() }
        call("deleteUpload") { api.deleteUpload(id) }
        call("uploadText") { api.uploadText(id) }
        for (surface in surfaces) {
            call("botLiveStatus") { api.botLiveStatus(id, surface) }
            call("botLiveStart") { api.botLiveStart(id, surface) }
            call("botLiveTicket") { api.botLiveTicket(id, surface) }
            call("botLiveDriver") { api.botLiveDriver(id, surface, true) }
            call("botLiveReset") { api.botLiveReset(id, surface) }
            call("liveProfiles") { api.liveProfiles(surface) }
            call("profileStart") { api.profileStart(surface, "p1") }
            call("profileTicket") { api.profileTicket(surface, "p1") }
            call("profileDriver") { api.profileDriver(surface, "p1", true) }
            call("profileReset") { api.profileReset(surface, "p1") }
        }
        call("botLiveResize") { api.botLiveResize(id, 800, 600) }
        call("profileResize") { api.profileResize("p1", 800, 600) }
        call("desktopApps") { api.desktopApps("p1") }
        call("openDesktopApp") { api.openDesktopApp("p1", "a1") }
        call("terminalTabs") { api.terminalTabs() }
        call("createTerminalTab") { api.createTerminalTab(80, 24) }
        call("closeTerminalTab") { api.closeTerminalTab("t1") }
        call("terminalTicket") { api.terminalTicket("t1") }
        call("dictationTicket") { api.dictationTicket() }
        call("featureOn") { api.featureOn("sandbox") }
        call("routines") { api.routines() }
        call("createRoutine") { api.createRoutine(id, "R", "p", Schedule.Interval(60)) }
        call("updateRoutine") { api.updateRoutine(id, null, "R", null, null) }
        call("deleteRoutine") { api.deleteRoutine(id) }
        call("pauseRoutine") { api.pauseRoutine(id) }
        call("resumeRoutine") { api.resumeRoutine(id) }
        call("runRoutine") { api.runRoutine(id) }
        call("routineRuns") { api.routineRuns(id) }
        call("tasks") { api.tasks() }
        call("createTask") { api.createTask("T") }
        call("updateTask") { api.updateTask(id, title = "T") }
        call("deleteTask") { api.deleteTask(id) }
        call("skills") { api.skills() }
        call("createSkill") { api.createSkill("s", "d", "b") }
        call("updateSkill") { api.updateSkill(id, name = "s") }
        call("deleteSkill") { api.deleteSkill(id) }
        call("memories") { api.memories(id) }
        call("createMemory") { api.createMemory(id, "m", "preference") }
        call("updateMemory") { api.updateMemory(id, text = "m") }
        call("deleteMemory") { api.deleteMemory(id) }
        call("connections") { api.connections() }
        call("connection") { api.connection(id) }
        call("createConnection") { api.createConnection("c", "https://mcp.test", null, null, "step") }
        call("setConnectionBots") { api.setConnectionBots(id, listOf("b1")) }
        call("setConnectionAllBots") { api.setConnectionAllBots(id, true) }
        call("deleteConnection") { api.deleteConnection(id, "step") }
        call("reconnectConnection") { api.reconnectConnection(id) }
        call("authorizeConnection") { api.authorizeConnection(id) }
        call("setConnectionTool") { api.setConnectionTool(id, "server", true) }
        call("vaultOverview") { api.vaultOverview() }
        call("vaultItem") { api.vaultItem("h1") }
        call("stepUp") { api.stepUp("pw") }
        call("revealVaultValue") { api.revealVaultValue("h1", "password", "step") }
        call("createVaultItem") { api.createVaultItem(JSONObject()) }
        call("linkVaultItem") { api.linkVaultItem("1password", "x", JSONObject(), "step") }
        call("moveVaultToOnePassword") { api.moveVaultToOnePassword() }
        call("updateVaultItem") { api.updateVaultItem("h1", JSONObject()) }
        call("deleteVaultItem") { api.deleteVaultItem("h1", false, "step") }
        call("credentialRequest") { api.credentialRequest(1) }
        call("submitCredentials") { api.submitCredentials(1, mapOf("a" to "b"), false) }
        call("cancelCredentialRequest") { api.cancelCredentialRequest(1) }
        call("guests") { api.guests() }
        call("addGuest") { api.addGuest("g@example.com", "pw", null) }
        call("removeGuest") { api.removeGuest(2) }

        call("code.harnesses") { code.harnesses() }
        call("code.events") { code.events().toList() }
        call("code.threads") { code.threads() }
        call("code.archived") { code.archived() }
        call("code.models") { code.models("fake") }
        call("code.projects") { code.projects() }
        call("code.create") { code.create("p1", "fake", "hi") }
        call("code.snapshot") { code.snapshot(id) }
        call("code.threadEvents") { code.threadEvents(id).toList() }
        call("code.markSeen") { code.markSeen(id, 1) }
        call("code.send") { code.send(id, "hi") }
        call("code.interrupt") { code.interrupt(id) }
        call("code.allow") { code.allow(id, "q1", true) }
        call("code.answer") { code.answer(id, "q1", mapOf("a" to "b")) }
        call("code.recover") { code.recover(id, "retry") }
        call("code.queued") { code.queued(id, "q1", "remove") }
        call("code.settings") { code.settings(id, model = "m") }
        call("code.setEffort") { code.setEffort(id, "high") }
        call("code.archive") { code.archive(id, true) }
        call("code.rename") { code.rename(id, "T") }
        call("code.delete") { code.delete(id) }
        call("code.reviewFiles") { code.reviewFiles(id) }
        call("code.reviewFile") { code.reviewFile(id, "a.ts") }
        call("code.markViewed") { code.markViewed(id, "a.ts", "h", true) }
        call("code.addReviewDraft") { code.addReviewDraft(id, "a.ts", 1, 1, "q", "b") }
        call("code.reviewDraftCount") { code.reviewDraftCount(id) }
        call("code.sendReview") { code.sendReview(id) }
        call("code.pulls") { code.pulls(id) }
        call("code.publish") { code.publish(id) }
        call("code.linkPull") { code.linkPull(id, 1) }
        call("code.unlinkPull") { code.unlinkPull(id) }
        call("code.setAutofix") { code.setAutofix(id, true) }
        call("code.runWorkflow") { code.runWorkflow(id, "ship") }
        call("code.rewind") { code.rewind(id, RewindPoint("u1", 1, 1, "hi")) }
        call("code.merge") { code.merge(id, "squash") }
        call("code.reviews") { code.reviews() }
        call("code.reviewInbox") { code.reviewInbox() }
        call("code.openReview") { code.openReview("acme/web#1") }
        call("code.review") { code.review("r1") }
        call("code.agentReview") { code.agentReview("r1") }
        call("code.decideFinding") { code.decideFinding("r1", "f1", true) }
        call("code.archiveReview") { code.archiveReview("r1") }
        call("code.submitReview") { code.submitReview("r1", ReviewVerdict.Approve, "") }
        call("code.reviewConversations") { code.reviewConversations("r1") }
        call("code.replyToConversation") { code.replyToConversation("r1", "c1", "b") }
        call("code.resolveConversation") { code.resolveConversation("r1", "c1") }
        call("code.githubDrafts") { code.githubDrafts(id) }
        call("code.addGithubDraft") { code.addGithubDraft(id, "a.ts", 1, "q", "b", "new") }
        call("code.removeGithubDraft") { code.removeGithubDraft(id, "d1") }
    }

    private fun publicMethods(type: Class<*>, prefix: String): Set<String> =
        type.declaredMethods
            .filter { Modifier.isPublic(it.modifiers) && !it.isSynthetic && !Modifier.isStatic(it.modifiers) }
            .map { prefix + it.name }
            .toSet()

    private fun served(): List<Pair<String, Regex>> {
        val text = ApiPathsTest::class.java.getResourceAsStream("/wire/endpoints.json")!!.use { it.readBytes().toString(Charsets.UTF_8) }
        val rows = JSONArray(text)
        return (0 until rows.length()).map { i ->
            val row = rows.getJSONObject(i)
            row.getString("method") to pattern(row.getString("path"))
        }
    }

    private fun pattern(path: String): Regex = Regex(
        path.split("/").joinToString("/") { segment ->
            val param = Regex("^:[A-Za-z0-9_]+(\\{(.+)\\})?$").find(segment)
            when {
                param == null -> Regex.escape(segment)
                param.groupValues[2].isNotEmpty() -> "(?:${param.groupValues[2]})"
                else -> "[^/]+"
            }
        },
    )

    @Test
    fun `every call the app makes is a method and path the server serves`() = runBlocking {
        everyCall()
        val routes = served()

        val silent = calls.filterValues { it.isEmpty() }.keys
        assertEquals("These calls sent no request", emptySet<String>(), silent)

        val unknown = calls.flatMap { (name, requests) ->
            requests.filter { request -> routes.none { (method, path) -> method == request.method && path.matches(request.path) } }
                .map { "$name: ${it.method} ${it.path}" }
        }
        assertEquals("The server serves no such route. Fix the path, or run pnpm mobile:fixtures if the server changed", emptyList<String>(), unknown)
    }

    @Test
    fun `the path check calls every public method of the API classes`() = runBlocking {
        everyCall()
        val expected = publicMethods(TinyAgentsApi::class.java, "") - "socket" + publicMethods(CodeApi::class.java, "code.")
        assertEquals(expected.sorted(), calls.keys.sorted())
    }

    @Test
    fun `a renamed path is caught`() {
        val routes = served()
        val known = routes.any { (method, path) -> method == "GET" && path.matches("/api/v1/bots/id1/messages") }
        val renamed = routes.any { (method, path) -> method == "GET" && path.matches("/api/v1/bots/id1/message") }
        assertEquals(listOf(true, false), listOf(known, renamed))
    }
}

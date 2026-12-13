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
import groot.mobile.data.vault.VaultPolicyDraft
import groot.mobile.data.vault.vaultCreateBody
import groot.mobile.data.vault.vaultPolicyBody
import groot.mobile.data.vault.vaultValueBody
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
import org.json.JSONTokener
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import okio.Buffer
import java.io.ByteArrayInputStream
import java.io.File
import java.lang.reflect.Modifier
import java.util.Collections

@RunWith(AndroidJUnit4::class)
class ApiPathsTest {
    private data class Sent(val method: String, val path: String, val target: String, val body: String?)

    private val sent: MutableList<Sent> = Collections.synchronizedList(mutableListOf())

    private val recorder = Interceptor { chain ->
        val request = chain.request()
        val body = request.body?.takeIf { it.contentType()?.subtype == "json" }?.let { Buffer().also(it::writeTo).readUtf8() }
        val query = request.url.encodedQuery?.let { "?$it" }.orEmpty()
        sent.add(Sent(request.method, request.url.encodedPath, request.url.encodedPath + query, body))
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
        val thread = "fake:t1"
        val surfaces = listOf("browser", "computer")
        call("needsSetup") { api.needsSetup() }
        call("login") { api.login("a@example.com", PASSWORD) }
        call("setup") { api.setup("a@example.com", PASSWORD, "A") }
        call("me") { api.me() }
        call("logout") { api.logout() }
        call("isGuest") { api.isGuest() }
        call("bots") { api.bots() }
        call("bot") { api.bot(id) }
        call("createBot") { api.createBot(DRAFT) }
        call("updateBot") { api.updateBot(id, DRAFT) }
        call("deleteBot") { api.deleteBot(id) }
        call("pinBot") { api.pinBot(id, true) }
        call("markRead") { api.markRead(id) }
        call("models") { api.models() }
        call("capabilities") { api.capabilities() }
        call("botStream") { api.botStream(id).toList() }
        call("eventsFeed") { api.eventsFeed().toList() }
        call("sendMessage") { api.sendMessage(id, "wire-request-1", "hi", listOf("0123456789abcdef01234567"), listOf("b2"), "followUp") }
        call("withdrawMessage") { api.withdrawMessage(id, "r1") }
        call("history") { api.history(id, "e1") }
        call("abort") { api.abort(id) }
        call("resetChat") { api.resetChat(id) }
        call("decideApproval") { api.decideApproval(id, 1, true) }
        call("decideApproval") { api.decideApproval(id, 1, true, alwaysAllow = "run_command") }
        call("decideApproval") { api.decideApproval(id, 1, true, grant = true, everyBot = true) }
        call("vapidKey") { api.vapidKey() }
        call("registerPushDevice") { api.registerPushDevice(PushDeviceBody("https://push.test", "p", "a", "fcm", "Pixel", "1.0.0")) }
        call("removePushDevice") { api.removePushDevice(id) }
        call("testPushDevice") { api.testPushDevice(id) }
        call("notificationSettings") { api.notificationSettings() }
        call("saveNotificationSettings") { api.saveNotificationSettings(NotificationPrefs.from(JSONObject())) }
        call("pushoverStatus") { api.pushoverStatus() }
        call("checkPushover") { api.checkPushover() }
        call("testPushover") { api.testPushover() }
        call("answerQuestions") { api.answerQuestions(id, 1, listOf(OwnerAnswer(listOf("yes"), "because"))) }
        call("answerQuestions") { api.answerQuestions(id, 1, null) }
        call("setYolo") { api.setYolo(id, true) }
        call("pastChats") { api.pastChats(id) }
        call("pastChat") { api.pastChat(id, "c1") }
        call("pastChatHistory") { api.pastChatHistory(id, "c1", "e1") }
        call("continuePastChat") { api.continuePastChat(id, "c1") }
        call("deletePastChat") { api.deletePastChat(id, "c1") }
        call("upload") { api.upload("a.txt", "text/plain", 1) { ByteArrayInputStream(byteArrayOf(1)) } }
        call("uploadContent") { api.uploadContent(id).close() }
        call("toolImage") { api.toolImage(id, "call1", null).close() }
        call("toolImage") { api.toolImage(id, "call1", "c1").close() }
        call("deleteUpload") { api.deleteUpload(id) }
        call("uploadText") { api.uploadText(id) }
        for (surface in surfaces) {
            call("botLiveStatus") { api.botLiveStatus(id, surface) }
            call("botLiveStart") { api.botLiveStart(id, surface) }
            call("botLiveTicket") { api.botLiveTicket(id, surface) }
            call("botLiveDriver") { api.botLiveDriver(id, surface, true) }
            call("botLiveReset") { api.botLiveReset(id, surface) }
            call("liveProfiles") { api.liveProfiles(surface) }
            call("profileStart") { api.profileStart(surface, "shared") }
            call("profileTicket") { api.profileTicket(surface, "shared") }
            call("profileDriver") { api.profileDriver(surface, "shared", true) }
            call("profileReset") { api.profileReset(surface, "shared") }
        }
        call("botLiveResize") { api.botLiveResize(id, 800, 600) }
        call("profileResize") { api.profileResize("shared", 800, 600) }
        call("desktopApps") { api.desktopApps("shared") }
        call("openDesktopApp") { api.openDesktopApp("shared", "a1") }
        call("terminalTabs") { api.terminalTabs() }
        call("createTerminalTab") { api.createTerminalTab(80, 24) }
        call("closeTerminalTab") { api.closeTerminalTab("t1") }
        call("terminalTicket") { api.terminalTicket("t1") }
        call("dictationTicket") { api.dictationTicket() }
        call("featureOn") { api.featureOn("sandbox") }
        call("routines") { api.routines() }
        call("createRoutine") { api.createRoutine(id, "R", "p", Schedule.Interval(60)) }
        call("createRoutine") { api.createRoutine(id, "R", "p", Schedule.Cron("0 9 * * *")) }
        call("createRoutine") { api.createRoutine(id, "R", "p", Schedule.Once("2026-12-09T09:00:00.000Z")) }
        call("updateRoutine") { api.updateRoutine(id, id, "R", "p", Schedule.Interval(30)) }
        call("deleteRoutine") { api.deleteRoutine(id) }
        call("pauseRoutine") { api.pauseRoutine(id) }
        call("resumeRoutine") { api.resumeRoutine(id) }
        call("runRoutine") { api.runRoutine(id) }
        call("routineRuns") { api.routineRuns(id) }
        call("tasks") { api.tasks() }
        call("createTask") { api.createTask("T", "d", "high") }
        call("updateTask") { api.updateTask(id, "T", "d", "done", "low", codeEngine = "t3") }
        call("deleteTask") { api.deleteTask(id) }
        call("handOverTask") { api.handOverTask("Book a flight", id, watch = true) }
        call("taskThread") { api.taskThread(id) }
        call("replyToTask") { api.replyToTask(id, "ok") }
        call("startTask") { api.startTask(id) }
        call("dismissTask") { api.dismissTask(id, "Not now") }
        call("watchHook") { api.watchHook(id) }
        call("moveTask") { api.moveTask(id, "b2") }
        call("decideTaskApproval") { api.decideTaskApproval(id, 4, true) }
        call("answerTaskQuestions") { api.answerTaskQuestions(id, 4, listOf(OwnerAnswer(listOf("Aisle")))) }
        call("skills") { api.skills() }
        call("createSkill") { api.createSkill("s", "d", "b") }
        call("updateSkill") { api.updateSkill(id, "s", "d", "b", listOf("b1"), false, 1) }
        call("deleteSkill") { api.deleteSkill(id) }
        call("memoryPages") { api.memoryPages() }
        call("saveMemoryPage") { api.saveMemoryPage("bot", "MEMORY.md", "- Prefers concise replies", botId = id) }
        call("deleteMemoryPage") { api.deleteMemoryPage(id) }
        call("memoryPageRevisions") { api.memoryPageRevisions(id) }
        call("undoMemoryPage") { api.undoMemoryPage(id) }
        call("dreamBotMemory") { api.dreamBotMemory(id) }
        call("connections") { api.connections() }
        call("connection") { api.connection(id) }
        call("createConnection") { api.createConnection("c", "https://mcp.test", null, null, "step") }
        call("createConnection") { api.createConnection("c", "https://mcp.test", "x-api-key", "secret", "step") }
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
        for (kind in listOf("login", "card", "api_key")) {
            val policy = VaultPolicyDraft.defaultFor(kind, "h1").copy(origins = listOf("https://bank.test"), bots = listOf("b1"))
            call("createVaultItem") { api.createVaultItem(vaultCreateBody(kind, "Bank", "bank.test", mapOf("password" to "pw"), policy)) }
            call("updateVaultItem") { api.updateVaultItem("h1", vaultPolicyBody(kind, policy), "step") }
            call("linkVaultItem") { api.linkVaultItem("onepassword", "x", policy.toJson(kind), "step") }
        }
                call("moveVaultToOnePassword") { api.moveVaultToOnePassword() }
        call("updateVaultItem") { api.updateVaultItem("h1", vaultValueBody("password", "pw")) }
        call("deleteVaultItem") { api.deleteVaultItem("h1", false, "step") }
        call("credentialRequest") { api.credentialRequest(1) }
        call("submitCredentials") { api.submitCredentials(1, mapOf("a" to "b"), false) }
        call("cancelCredentialRequest") { api.cancelCredentialRequest(1) }
        call("guests") { api.guests() }
        call("addGuest") { api.addGuest("g@example.com", PASSWORD, null) }
        call("removeGuest") { api.removeGuest(2) }

        call("code.harnesses") { code.harnesses() }
        call("code.events") { code.events().toList() }
        call("code.threads") { code.threads() }
        call("code.archived") { code.archived() }
        call("code.models") { code.models("fake") }
        call("code.projects") { code.projects() }
        call("code.create") { code.create("p1", "fake", "hi", "m", "high", "default") }
        call("code.snapshot") { code.snapshot(thread) }
        call("code.threadEvents") { code.threadEvents(thread).toList() }
        call("code.markSeen") { code.markSeen(thread, 1) }
        call("code.send") { code.send(thread, "hi") }
        call("code.send") { code.send(thread, "hi", queue = true) }
        call("code.interrupt") { code.interrupt(thread) }
        call("code.allow") { code.allow(thread, "q1", true) }
        call("code.answer") { code.answer(thread, "q1", mapOf("a" to "b")) }
        call("code.recover") { code.recover(thread, "retry") }
        call("code.queued") { code.queued(thread, "q1", "remove") }
        call("code.settings") { code.settings(thread, model = "m", permissionMode = "default") }
        call("code.setEffort") { code.setEffort(thread, "high") }
        call("code.setEffort") { code.setEffort(thread, null) }
        call("code.archive") { code.archive(thread, true) }
        call("code.rename") { code.rename(thread, "T") }
        call("code.delete") { code.delete(thread) }
        call("code.reviewFiles") { code.reviewFiles(thread) }
        call("code.reviewFile") { code.reviewFile(thread, "a.ts") }
        call("code.markViewed") { code.markViewed(thread, "a.ts", "h", true) }
        call("code.addReviewDraft") { code.addReviewDraft(thread, "a.ts", 1, 1, "q", "b") }
        call("code.reviewDraftCount") { code.reviewDraftCount(thread) }
        call("code.sendReview") { code.sendReview(thread) }
        call("code.pulls") { code.pulls(thread) }
        call("code.publish") { code.publish(thread) }
        call("code.linkPull") { code.linkPull(thread, 1) }
        call("code.unlinkPull") { code.unlinkPull(thread) }
        call("code.setAutofix") { code.setAutofix(thread, true) }
        call("artifacts") { api.artifacts() }
        call("artifact") { api.artifact(id, "art_abc123") }
        call("artifactVersion") { api.artifactVersion(id, "art_abc123", 2) }
        call("artifactRaw") { api.artifactRaw(id, "art_abc123", 2) }
        call("artifactRawRequest") {
            val (url, headers) = api.artifactRawRequest(id, "art_abc123", 2)
            val request = okhttp3.Request.Builder().url(url).apply { headers.forEach { (name, value) -> header(name, value) } }.build()
            OkHttpClient.Builder().addInterceptor(recorder).build().newCall(request).execute().close()
        }
        call("code.runWorkflow") { code.runWorkflow(thread, "ship") }
        call("code.rewind") { code.rewind(thread, RewindPoint("u1", 1, 1, "hi")) }
        call("code.merge") { code.merge(thread, "squash") }
        call("code.reviews") { code.reviews() }
        call("code.reviewInbox") { code.reviewInbox() }
        call("code.openReview") { code.openReview("acme/web#1") }
        call("code.review") { code.review("r1") }
        call("code.agentReview") { code.agentReview("r1") }
        call("code.decideFinding") { code.decideFinding("r1", "f1", true) }
        call("code.archiveReview") { code.archiveReview("r1") }
        call("code.submitReview") { code.submitReview("r1", ReviewVerdict.Approve, "") }
        call("code.submitReview") { code.submitReview("r1", ReviewVerdict.RequestChanges, "Fix it") }
        call("code.reviewConversations") { code.reviewConversations("r1") }
        call("code.replyToConversation") { code.replyToConversation("r1", "c1", "b") }
        call("code.resolveConversation") { code.resolveConversation("r1", "c1") }
        call("code.githubDrafts") { code.githubDrafts(thread) }
        call("code.addGithubDraft") { code.addGithubDraft(thread, "a.ts", 1, "q", "b", "new") }
        call("code.removeGithubDraft") { code.removeGithubDraft(thread, "d1") }
    }

    private fun publicMethods(type: Class<*>, prefix: String): Set<String> =
        type.declaredMethods
            .filter { Modifier.isPublic(it.modifiers) && !it.isSynthetic && !Modifier.isStatic(it.modifiers) }
            .map { prefix + it.name }
            .toSet()

    private data class Route(val method: String, val pattern: Regex, val path: String)

    private fun served(): List<Route> {
        val text = ApiPathsTest::class.java.getResourceAsStream("/wire/endpoints.json")!!.use { it.readBytes().toString(Charsets.UTF_8) }
        val rows = JSONArray(text)
        return (0 until rows.length()).map { i ->
            val row = rows.getJSONObject(i)
            Route(row.getString("method"), pattern(row.getString("path")), row.getString("path"))
        }
    }

    private fun canonical(value: Any?, indent: String = ""): String {
        val inner = "$indent  "
        return when (value) {
            null, JSONObject.NULL -> "null"
            is JSONObject -> canonical(value.keys().asSequence().associateWith { value.opt(it) }, indent)
            is JSONArray -> canonical((0 until value.length()).map { value.opt(it) }, indent)
            is Map<*, *> -> if (value.isEmpty()) {
                "{}"
            } else {
                value.entries.sortedBy { it.key.toString() }
                    .joinToString(",\n", "{\n", "\n$indent}") { "$inner${quoted(it.key.toString())}: ${canonical(it.value, inner)}" }
            }
            is List<*> -> if (value.isEmpty()) "[]" else value.joinToString(",\n", "[\n", "\n$indent]") { "$inner${canonical(it, inner)}" }
            is String -> quoted(value)
            else -> value.toString()
        }
    }

    private fun quoted(text: String): String = buildString {
        append('"')
        for (c in text) {
            when {
                c == '"' || c == '\\' -> append('\\').append(c)
                c == '\n' -> append("\\n")
                c < ' ' -> append("\\u%04x".format(c.code))
                else -> append(c)
            }
        }
        append('"')
    }

    private fun bodySamples(): String {
        val routes = served()
        val samples = calls.flatMap { (name, requests) ->
            requests.mapNotNull { request ->
                val body = request.body ?: return@mapNotNull null
                val route = routes.firstOrNull { it.method == request.method && it.pattern.matches(request.path) } ?: return@mapNotNull null
                mapOf("call" to name, "method" to request.method, "route" to route.path, "path" to request.target, "body" to JSONTokener(body).nextValue())
            }
        }
        return canonical(samples) + "\n"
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
    fun `every request body the app sends is recorded for the server's schema check`() = runBlocking {
        everyCall()
        val samples = bodySamples()
        val file = File(REQUESTS)
        if (System.getenv("WIRE_REQUESTS_UPDATE") == "1") file.writeText(samples)
        assertEquals(
            "$REQUESTS differs from the bodies the app sends. In mobile/android run " +
                "WIRE_REQUESTS_UPDATE=1 ./gradlew :app:testDebugUnitTest --tests groot.mobile.ApiPathsTest --rerun, " +
                "then pnpm test -- tests/server/mobile in the tiny-agents root",
            file.readText(),
            samples,
        )
    }

    @Test
    fun `a renamed path is caught`() {
        val routes = served()
        val known = routes.any { (method, path) -> method == "GET" && path.matches("/api/v1/bots/id1/messages") }
        val renamed = routes.any { (method, path) -> method == "GET" && path.matches("/api/v1/bots/id1/message") }
        assertEquals(listOf(true, false), listOf(known, renamed))
    }

    private companion object {
        const val REQUESTS = "src/test/resources/wire-requests.json"
        const val PASSWORD = "correct horse"

        val DRAFT = BotDraft(
            name = "A",
            description = "d",
            systemPrompt = "s",
            modelId = "m",
            toolPermissions = mapOf("run_command" to "ask"),
            skillIds = listOf("s1"),
            connectionIds = listOf("c1"),
            guestIds = listOf(2),
            memoryEnabled = true,
            autoReview = false,
            yoloByDefault = false,
            browserProfile = "own",
        )
    }
}

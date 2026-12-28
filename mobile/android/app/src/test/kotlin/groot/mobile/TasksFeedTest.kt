package groot.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.mobile.data.BotsStore
import groot.mobile.data.Notices
import groot.mobile.data.api.ApiClient
import groot.mobile.data.api.ApiSession
import groot.mobile.data.api.TinyAgentsApi
import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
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

@RunWith(AndroidJUnit4::class)
class TasksFeedTest {
    private val fixture = JSONObject(File("src/test/resources/wire/get-tasks.json").readText())

    private fun task(id: String) = JSONObject(fixture.getJSONArray("tasks").getJSONObject(0).toString()).put("id", id)

    @Test
    fun `the feed opening, a tasks change and a question in a task's thread each reread the server's needs-you count`() {
        val taskReads = AtomicInteger()
        val feedOpens = AtomicInteger()
        val server = Interceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            val (code, body) = when {
                path.endsWith("/events") && feedOpens.getAndIncrement() == 0 ->
                    200 to "data: {\"type\":\"ping\"}\n\ndata: {\"type\":\"tasks.changed\"}\n\n" +
                        "data: {\"type\":\"activity\",\"conversation\":\"146\",\"busy\":true,\"approvals\":0,\"questions\":1}\n\n"
                path.endsWith("/events") -> 403 to "{}"
                path.endsWith("/tasks") -> {
                    taskReads.incrementAndGet()
                    val tasks = JSONArray().put(task("t1")).put(task("t2")).put(task("t3"))
                    val home = JSONObject(fixture.toString()).put("tasks", tasks).put("needsYou", 2)
                    200 to JSONObject().put("success", true).put("data", home).toString()
                }
                else -> 200 to """{"success":true,"data":[]}"""
            }
            Response.Builder()
                .request(request)
                .protocol(Protocol.HTTP_1_1)
                .code(code)
                .message("OK")
                .body(body.toResponseBody((if (path.endsWith("/events")) "text/event-stream" else "application/json").toMediaType()))
                .build()
        }
        val session = object : ApiSession {
            override val serverUrl = "http://feed.test"
            override val token = "token"
            override fun onSessionInvalid() {}
        }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        val store = BotsStore(TinyAgentsApi(ApiClient(session, OkHttpClient.Builder().addInterceptor(server).build())), scope, Notices())
        try {
            store.start()
            val state = runBlocking { withTimeout(10_000) { store.state.first { it.tasksVersion >= 3 } } }
            assertEquals(2, state.tasksNeedingYou)
            assertEquals(3, taskReads.get())
        } finally {
            scope.cancel()
        }
    }
}

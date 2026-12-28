package groot.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.AskKind
import groot.mobile.data.api.TaskPhase
import groot.mobile.data.api.arr
import groot.mobile.data.api.mapObjects
import groot.mobile.data.api.string
import groot.mobile.data.tasks.askLabel
import groot.mobile.data.tasks.handoffStatusLabel
import groot.mobile.data.tasks.originLine
import groot.mobile.data.tasks.taskLine
import groot.mobile.data.tasks.taskPhaseLabel
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TaskWordsTest {
    private val web = JSONObject(
        (TaskWordsTest::class.java.getResourceAsStream("/task-words.json")
            ?: error("No task-words.json: run pnpm mobile:fixtures in the tiny-agents root"))
            .use { it.readBytes().toString(Charsets.UTF_8) },
    )

    private fun eachLabel(name: String, check: (String, String) -> Unit) {
        val labels = web.getJSONObject(name)
        assertTrue("task-words.json has no $name", labels.length() > 0)
        labels.keys().forEach { key -> check(key, labels.getString(key)) }
    }

    @Test
    fun `a task's line and origin say what the web says`() {
        val cases = web.arr("tasks").mapObjects { case ->
            val task = OwnerTask.from(case.getJSONObject("task"))
            val words = case.getJSONObject("words")
            val about = case.string("about")
            assertEquals(about, words.string("line"), taskLine(task))
            assertEquals(about, words.string("origin"), originLine(task))
        }
        assertTrue("task-words.json has no tasks", cases.isNotEmpty())
    }

    @Test
    fun `a task's phase is named as on the web`() = eachLabel("phases") { phase, label ->
        assertEquals(phase, label, taskPhaseLabel(TaskPhase.of(phase)))
    }

    @Test
    fun `what an ask wants of the owner is named as on the web`() = eachLabel("asks") { kind, label ->
        assertEquals(kind, label, askLabel(AskKind.of(kind)))
    }

    @Test
    fun `a hand-off's status is named as on the web`() = eachLabel("handoffs") { status, label ->
        assertEquals(status, label, handoffStatusLabel(status))
    }
}

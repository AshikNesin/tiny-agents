package groot.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.mobile.data.api.ToolCall
import groot.mobile.data.api.arr
import groot.mobile.data.api.mapObjects
import groot.mobile.data.api.string
import groot.mobile.data.api.stringOrNull
import groot.mobile.data.chat.approvalNote
import groot.mobile.data.chat.credentialRequestText
import groot.mobile.data.chat.vaultApprovalText
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ApprovalWordsTest {
    private val web = JSONObject(
        (ApprovalWordsTest::class.java.getResourceAsStream("/approval-words.json")
            ?: error("No approval-words.json: run pnpm mobile:fixtures in the tiny-agents root"))
            .use { it.readBytes().toString(Charsets.UTF_8) },
    )
    private val bot = web.string("bot")
    private val now = web.getLong("now")

    private fun <T> eachCase(name: String, check: (JSONObject) -> T) {
        val cases = web.arr(name).mapObjects(check)
        assertTrue("approval-words.json has no $name", cases.isNotEmpty())
    }

    @Test
    fun `a vault approval says what the web says`() = eachCase("vault") { case ->
        val said = vaultApprovalText(ToolCall.from(case.getJSONObject("call")), bot, now)
        val words = case.getJSONObject("words")
        val about = case.string("about")
        assertEquals(about, words.string("title"), said.title)
        assertEquals(about, words.stringOrNull("command"), said.command)
        assertEquals(about, words.string("description"), said.description)
    }

    @Test
    fun `a sign-in request says what the web says`() = eachCase("credentials") { case ->
        val (title, description) = credentialRequestText(ToolCall.from(case.getJSONObject("call")), bot, now)
        val words = case.getJSONObject("words")
        val about = case.string("about")
        assertEquals(about, words.string("title"), title)
        assertEquals(about, words.string("description"), description)
    }

    @Test
    fun `an approval note says what the web says`() = eachCase("notes") { case ->
        assertEquals(
            case.toString(),
            case.stringOrNull("words")?.ifEmpty { null },
            approvalNote(case.stringOrNull("note"), case.stringOrNull("approval")),
        )
    }
}

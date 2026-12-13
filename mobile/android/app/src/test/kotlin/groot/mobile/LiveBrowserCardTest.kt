package groot.mobile

import groot.mobile.data.api.MessageRole
import groot.mobile.feature.live.liveBrowserCall
import groot.mobile.feature.live.siteOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LiveBrowserCardTest {
    private val asked = message("u1", MessageRole.User, "Check mcpbuilder.app")
    private val searched = message("a1", MessageRole.Assistant, "", toolCalls = listOf(tool("tool_search")))
    private val opened = message("a2", MessageRole.Assistant, "", toolCalls = listOf(tool("browser_navigate", mapOf("url" to "https://mcpbuilder.app")), tool("browser_snapshot")))
    private val replied = message("a3", MessageRole.Assistant, "The site is up.")

    private val thanked = message("u2", MessageRole.User, "Thanks")

    @Test
    fun `the card goes on the newest browser step since the owner last wrote`() {
        assertEquals("browser_snapshot-0", liveBrowserCall(listOf(asked, searched, opened, replied), busy = false))
    }

    @Test
    fun `the card stays on the last turn's step until the new turn browses or ends`() {
        assertEquals("browser_snapshot-0", liveBrowserCall(listOf(asked, opened, thanked), busy = false))
        assertEquals("browser_snapshot-0", liveBrowserCall(listOf(asked, opened, thanked, searched), busy = true))
        val again = message("a4", MessageRole.Assistant, "", toolCalls = listOf(tool("browser_click", mapOf("ref" to "e1"))))
        assertEquals(again.toolCalls.single().id, liveBrowserCall(listOf(asked, opened, thanked, searched, again), busy = true))
    }

    @Test
    fun `no card once a turn ends without browsing, or two turns after the last browser step`() {
        assertNull(liveBrowserCall(listOf(asked, opened, thanked, replied), busy = false))
        assertNull(liveBrowserCall(listOf(asked, searched, replied), busy = false))
        val third = message("u3", MessageRole.User, "And now?")
        assertNull(liveBrowserCall(listOf(asked, opened, thanked, replied, third), busy = true))
    }

    @Test
    fun `the card names the site by its host`() {
        assertEquals("mcpbuilder.app", siteOf("https://mcpbuilder.app/leaderboard"))
        assertEquals("Browser", siteOf(null))
        assertEquals("about:blank", siteOf("about:blank"))
    }
}

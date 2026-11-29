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

    @Test
    fun `the card goes on the newest browser step since the owner last wrote`() {
        assertEquals("browser_snapshot-0", liveBrowserCall(listOf(asked, searched, opened, replied)))
    }

    @Test
    fun `no card once the owner writes again or when the turn never browsed`() {
        assertNull(liveBrowserCall(listOf(asked, opened, message("u2", MessageRole.User, "Thanks"))))
        assertNull(liveBrowserCall(listOf(asked, searched, replied)))
    }

    @Test
    fun `the card names the site by its host`() {
        assertEquals("mcpbuilder.app", siteOf("https://mcpbuilder.app/leaderboard"))
        assertEquals("Browser", siteOf(null))
        assertEquals("about:blank", siteOf("about:blank"))
    }
}

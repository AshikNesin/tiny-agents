package groot.mobile

import groot.mobile.feature.chat.spliceTranscript
import org.junit.Assert.assertEquals
import org.junit.Test

class DictationTest {
    @Test
    fun `spoken words follow the draft with one space`() {
        assertEquals("Fix the login bug", spliceTranscript("Fix the", "login bug"))
        assertEquals("Fix the login bug", spliceTranscript("Fix the ", "login bug"))
    }

    @Test
    fun `an empty draft or nothing spoken adds no space`() {
        assertEquals("Hello there.", spliceTranscript("", "Hello there."))
        assertEquals("Note:", spliceTranscript("Note:", ""))
    }
}

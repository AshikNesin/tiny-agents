package groot.mobile

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.mobile.data.api.SessionUser
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36], qualifiers = "w412dp-h915dp-xxhdpi")
class BackNavigationTest {
    @get:Rule
    val compose = createAndroidComposeRule<MainActivity>()

    private val container get() = (compose.activity.application as GrootMobileApp).container

    @After
    fun signOut() = runBlocking { container.session.forgetServer() }

    @Test
    fun `tapping Back twice while the screen slides away leaves one screen, not two`() {
        runBlocking {
            container.session.setServer("http://127.0.0.1:9")
            container.session.signedIn("token", SessionUser(1, "ashik@example.com", "Ashik"))
        }
        compose.waitUntilAtLeastOneExists(hasText("Could not reach your server"), 10_000)
        compose.onNodeWithContentDescription("Open the menu").performClick()
        compose.onNodeWithText("Ashik").performClick()
        compose.onNodeWithText("About").performScrollTo().performClick()
        compose.onNodeWithText("Could not reach your server").assertDoesNotExist()
        compose.mainClock.autoAdvance = false
        val back = compose.onAllNodes(hasAnyDescendant(hasContentDescription("Navigate up")) and hasClickAction(), useUnmergedTree = true).fetchSemanticsNodes().last()
        val tap = back.config[SemanticsActions.OnClick].action!!
        compose.runOnUiThread {
            tap()
            tap()
        }
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        compose.onNodeWithText("Sign out").assertExists()
    }
}

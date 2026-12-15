package groot.mobile

import groot.mobile.data.api.CredentialRequest
import groot.mobile.data.api.ToolStatus
import groot.mobile.data.api.VaultUse
import groot.mobile.data.api.ArtifactRef
import groot.mobile.data.chat.ToolCard
import groot.mobile.data.chat.ToolPhase
import groot.mobile.data.chat.approvalNote
import groot.mobile.data.chat.approvalText
import groot.mobile.data.chat.credentialRequestText
import groot.mobile.data.chat.durationText
import groot.mobile.data.chat.formatWait
import groot.mobile.data.chat.stepTitle
import groot.mobile.data.chat.toolLabel
import groot.mobile.data.chat.toolkitNames
import groot.mobile.data.chat.workLine
import groot.mobile.data.chat.vaultApprovalText
import groot.mobile.data.chat.viewOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolCallTextTest {
    @Test
    fun `labels come from the catalog, else from the tool's name`() {
        assertEquals("Searched the web", toolLabel(sampleLabels, "web_search"))
        assertEquals("Create Issue via linear", toolLabel(sampleLabels, "mcp__linear__create_issue"))
        assertEquals("save skill", toolLabel(sampleLabels, "save_skill"))
        assertEquals("Loaded a skill “pdf”", stepTitle(tool("load_skill", mapOf("name" to "pdf")), sampleLabels))
        assertEquals("Opened a page “https://x.test”", stepTitle(tool("browser_open", mapOf("url" to "https://x.test")), sampleLabels))
    }

    @Test
    fun `an approval card says what the bot wants, with long payloads folded`() {
        val text = approvalText(tool("run_command", mapOf("name" to "ls -la")), "Ops", sampleLabels)
        assertEquals("Ops wants to run a command: “ls -la”", text.title)
        assertNull(text.foldedPayload)
        val long = approvalText(tool("update_instructions", mapOf("append" to "x".repeat(200))), "Ops", sampleLabels)
        assertEquals(200, long.foldedPayload?.length)
        val newBot = approvalText(tool("create_bot", mapOf("name" to "Helper", "description" to "Helps")), "Ops", sampleLabels)
        assertEquals(listOf("Description", "Model", "Instructions"), newBot.facts.map { it.label })
    }

    @Test
    fun `an approval leads with the stated intent and keeps code out of the title`() {
        val script = "const r = await tools.browser_run({ code: \"await page.goto('nesin.io')\" });"
        val stated = approvalText(
            tool("codemode", mapOf("intent" to "Open nesin.io to check the deployed page", "code" to script)),
            "Ops",
            sampleLabels,
        )
        assertEquals("Ops wants to open nesin.io to check the deployed page", stated.title)
        assertEquals(script, stated.foldedPayload)
        val unstated = approvalText(tool("run_command", mapOf("command" to "pnpm test")), "Ops", sampleLabels)
        assertEquals("Ops wants to run a command", unstated.title)
        assertEquals("pnpm test", unstated.foldedPayload)
        assertEquals(
            "Run the bot-avatar tests",
            stepTitle(tool("run_command", mapOf("intent" to "Run the bot-avatar tests", "command" to "x")), sampleLabels),
        )
    }

    @Test
    fun `a saved artifact gets a card, one still running or failed does not`() {
        val saved = tool("artifact_write", status = ToolStatus.Done).copy(artifact = ArtifactRef("a1", "art_x", "Trip plan", "markdown", 2))
        assertEquals(ToolCard.Artifact, viewOf(saved).card)
        assertEquals(ToolCard.Artifact, viewOf(saved, readOnly = true).card)
        assertNull(viewOf(saved.copy(status = ToolStatus.Running)).card)
        assertNull(viewOf(saved.copy(status = ToolStatus.Error)).card)
    }

    @Test
    fun `each waiting status gets its card, and a past chat gets none`() {
        val approval = tool("x", status = ToolStatus.AwaitingApproval, taskId = 1)
        assertEquals(ToolCard.Approval, viewOf(approval).card)
        assertNull(viewOf(approval, readOnly = true).card)
        assertEquals("not answered", viewOf(approval, readOnly = true).note)
        val vault = approval.copy(vault = VaultUse("h", "GitHub", "login", "browser_fill_secret", "https://github.com", null, null, "ashik", true, emptyList(), emptyList()))
        assertEquals(ToolCard.VaultApproval, viewOf(vault).card)
        val credentials = tool("request_credentials", status = ToolStatus.AwaitingCredentials, taskId = 2)
            .copy(credentials = CredentialRequest("pending", "https://github.com", "Sign in to GitHub", "to open the repo", emptyList(), emptyList(), null))
        assertEquals(ToolCard.Credentials, viewOf(credentials).card)
        assertEquals("Ops needs you on github.com", credentialRequestText(credentials, "Ops", FIXED_NOW).first)
        assertEquals(ToolPhase.Failed, viewOf(tool("x", status = ToolStatus.Denied)).phase)
        assertEquals("denied by you", viewOf(tool("x", status = ToolStatus.Denied)).note)
    }

    @Test
    fun `a vault card names the item and where it goes, never a value`() {
        val call = tool("browser_fill_secret", status = ToolStatus.AwaitingApproval, taskId = 1).copy(
            vault = VaultUse("visa", "Visa", "card", "browser_fill_secret", "https://shop.test", "Visa", "4242", null, true, emptyList(), emptyList()),
            expiresAt = FIXED_NOW + 150_000,
        )
        val text = vaultApprovalText(call, "Shopper", FIXED_NOW)
        assertEquals("Shopper wants to fill Visa ••4242 on https://shop.test", text.title)
        assertTrue(text.description.endsWith("Expires in 3 minutes."))
    }

    @Test
    fun `finished work reads as one quiet line`() {
        val calls = listOf(tool("web_search"), tool("web_fetch", mapOf("url" to "a")), tool("browser_open", status = ToolStatus.Error), tool("tool_search"))
        val line = workLine(calls, reasoning = null, streaming = false, startedAt = FIXED_NOW, createdAt = FIXED_NOW, labels = sampleLabels, now = FIXED_NOW)!!
        assertEquals("Used Web and Browser (4 actions)", line.title)
        assertEquals("· 1 failed", line.failed)
        assertEquals("3.2s", line.duration)
        assertEquals("Web, Browser and 1 more", toolkitNames(calls + tool("run_command"), sampleLabels))
        assertEquals("Ran a command “ls”", workLine(listOf(tool("run_command", mapOf("name" to "ls"))), null, false, FIXED_NOW, FIXED_NOW, sampleLabels, FIXED_NOW)!!.title)
        assertEquals("Thought", workLine(emptyList(), "hmm", false, FIXED_NOW, FIXED_NOW, sampleLabels, FIXED_NOW)!!.title)
        assertNull(workLine(emptyList(), null, false, FIXED_NOW, FIXED_NOW, sampleLabels, FIXED_NOW))
    }

    @Test
    fun `live work shows the running step and the time since the turn began`() {
        val calls = listOf(tool("web_search"), tool("browser_open", mapOf("url" to "https://x.test"), status = ToolStatus.Running))
        val line = workLine(calls, null, streaming = true, startedAt = FIXED_NOW - 82_000, createdAt = FIXED_NOW, labels = sampleLabels, now = FIXED_NOW)!!
        assertEquals("Opened a page “https://x.test”", line.title)
        assertTrue(line.live)
        assertEquals("1m 22s", line.duration)
        assertEquals("Thinking…", workLine(emptyList(), "hmm", true, FIXED_NOW, FIXED_NOW, sampleLabels, FIXED_NOW)!!.title)
    }

    @Test
    fun `durations, waits and approval notes read naturally`() {
        assertEquals("800ms", durationText(tool("x")))
        assertEquals("1.2s · waited 1m 40s for you", durationText(tool("x", durationMs = 1200).copy(waitedMs = 100_000)))
        assertEquals("2h 5m", formatWait(125 * 60_000L))
        assertEquals("auto-approved (YOLO)", approvalNote(null, "yolo"))
        assertEquals("nobody answered in time · approved by you", approvalNote("nobody answered in time", "approved"))
        assertNull(approvalNote(null, null))
    }
}

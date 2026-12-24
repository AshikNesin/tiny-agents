package groot.mobile.data.chat

import groot.mobile.data.api.Capability
import groot.mobile.data.api.ToolCall
import java.net.URI
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.roundToLong
import org.json.JSONException
import org.json.JSONObject

data class ToolLabels(
    val done: Map<String, String> = emptyMap(),
    val ask: Map<String, String> = emptyMap(),
    val toolkit: Map<String, String> = emptyMap(),
) {
    companion object {
        fun of(capabilities: List<Capability>): ToolLabels {
            val tools = capabilities.flatMap { it.tools }
            return ToolLabels(
                done = tools.associate { it.name to it.label },
                ask = tools.mapNotNull { tool -> tool.askLabel?.let { tool.name to it } }.toMap(),
                toolkit = capabilities.flatMap { cap -> cap.tools.map { it.name to cap.name } }.toMap(),
            )
        }
    }
}

private val MCP_NAME = Regex("^mcp__([a-z0-9-]+)__(.+)$")

fun toolLabel(labels: ToolLabels, name: String): String {
    labels.done[name]?.let { return it }
    MCP_NAME.find(name)?.let { match ->
        val pretty = match.groupValues[2].replace('_', ' ').split(' ')
            .joinToString(" ") { word -> word.replaceFirstChar { it.titlecase(Locale.ROOT) } }
        return "$pretty via ${match.groupValues[1]}"
    }
    return name.replace('_', ' ')
}

fun toolAskLabel(labels: ToolLabels, name: String): String = labels.ask[name] ?: "use ${toolLabel(labels, name)}"

private const val CALL_TOOL_NAME = "call_tool"

fun gatedCall(call: ToolCall): ToolCall {
    if (call.name != CALL_TOOL_NAME) return call.gated?.let { call.copy(name = it) } ?: call
    val inner = (call.args["name"] as? String) ?: (call.args["tool"] as? String)
    if (inner.isNullOrBlank()) return call
    val args = (call.args["arguments"] as? Map<*, *>).orEmpty().entries.associate { (key, value) -> key.toString() to value }
    return call.copy(name = call.gated ?: inner, args = args)
}

private const val SUMMARY_LENGTH = 60
private val TELLING_ARGS = listOf("title", "query", "url", "name", "id", "to", "text")

fun argSummary(call: ToolCall): String {
    for (key in TELLING_ARGS) {
        val value = call.args[key]
        if (value is String && value.isNotBlank()) return value.trim().take(SUMMARY_LENGTH)
    }
    val first = call.args.entries.firstOrNull { it.key != INTENT_ARG }?.value
    return if (first is String) first.take(SUMMARY_LENGTH) else ""
}

private const val INTENT_ARG = "intent"
private val CODE_ARGS = listOf("code", "script", "command", "cmd")

fun statedIntent(call: ToolCall): String? =
    (call.args[INTENT_ARG] as? String)?.replace(Regex("\\s+"), " ")?.trim()?.ifEmpty { null }

fun codeArg(call: ToolCall): String? =
    CODE_ARGS.firstNotNullOfOrNull { key -> (call.args[key] as? String)?.takeIf { it.isNotBlank() } }

private fun midSentence(text: String): String =
    if (text.length > 1 && text[0].isUpperCase() && text[1].isLowerCase()) {
        text[0].lowercaseChar() + text.substring(1)
    } else {
        text
    }

fun stepLabel(call: ToolCall, labels: ToolLabels): String =
    if (call.name == "load_skill") "Loaded a skill" else toolLabel(labels, call.name)

fun stepTitle(made: ToolCall, labels: ToolLabels): String {
    val call = gatedCall(made)
    statedIntent(call)?.let { return it }
    val summary = argSummary(call)
    return stepLabel(call, labels) + if (summary.isNotEmpty()) " “$summary”" else ""
}

private const val PAYLOAD_FOLD = 120

fun approvalPayload(call: ToolCall): String {
    for (key in listOf("instructions", "append")) {
        val value = call.args[key]
        if (value is String && value.isNotBlank()) return value
    }
    return argSummary(call)
}

data class ApprovalFact(val label: String, val value: String)

fun previewFacts(preview: String): List<ApprovalFact>? {
    val args = try {
        JSONObject(preview)
    } catch (_: JSONException) {
        return null
    }
    return args.keys().asSequence().map { key ->
        ApprovalFact(key.replace('_', ' ').replaceFirstChar { it.titlecase(Locale.ROOT) }, args.get(key).toString())
    }.toList()
}

data class ApprovalText(
    val title: String,
    val facts: List<ApprovalFact>,
    val foldedPayload: String?,
)

private fun newBotFacts(args: Map<String, Any?>): List<ApprovalFact> {
    fun text(key: String) = (args[key] as? String)?.trim().orEmpty()
    val instructions = text("instructions")
    return buildList {
        if (text("description").isNotEmpty()) add(ApprovalFact("Description", text("description")))
        add(ApprovalFact("Model", text("model").ifEmpty { "default model" }))
        if (instructions.length <= PAYLOAD_FOLD) add(ApprovalFact("Instructions", instructions.ifEmpty { "(none)" }))
    }
}

fun approvalText(made: ToolCall, botName: String, labels: ToolLabels): ApprovalText {
    val call = gatedCall(made)
    val ask = toolAskLabel(labels, call.name)
    val intent = statedIntent(call)
    val code = codeArg(call)
    val summary = argSummary(call)
    val payload = code ?: approvalPayload(call)
    return ApprovalText(
        title = when {
            intent != null -> "$botName wants to ${midSentence(intent)}"
            code != null -> "$botName wants to $ask"
            else -> "$botName wants to $ask" + if (summary.isNotEmpty()) ": “$summary”" else ""
        },
        facts = if (call.name == "create_bot") newBotFacts(call.args) else emptyList(),
        foldedPayload = payload.takeIf { code != null || it.length > PAYLOAD_FOLD },
    )
}

fun expiryText(expiresAt: Long?, now: Long): String {
    if (expiresAt == null) return ""
    val minutes = max(0, ceil((expiresAt - now) / 60_000.0).toInt())
    return " Expires in ${if (minutes == 1) "1 minute" else "$minutes minutes"}."
}

data class VaultApprovalText(val title: String, val command: String?, val description: String)

fun vaultApprovalText(call: ToolCall, botName: String, now: Long): VaultApprovalText {
    val vault = requireNotNull(call.vault)
    val what = if (vault.cardBrand != null) "${vault.cardBrand} ••${vault.cardLast4.orEmpty()}" else vault.label
    val expiry = expiryText(call.expiresAt, now)
    if (vault.tool == "exec" || vault.tool == "run_command") {
        val verb = if (vault.env.size == 1) "is" else "are"
        val hosts = vault.hosts.joinToString(", ").ifEmpty { "nothing" }
        return VaultApprovalText(
            title = "$botName wants to run a command with $what",
            command = vault.target,
            description = "${vault.env.joinToString(", ")} $verb set for this command only, and it can reach only $hosts. " +
                "$botName never sees the value, but the command can use it: check what it does.$expiry",
        )
    }
    if (vault.tool == "browser_save_secret") {
        val hosts = if (vault.hosts.isNotEmpty()) " (allowed hosts: ${vault.hosts.joinToString(", ")})" else ""
        return VaultApprovalText(
            title = "$botName wants to save $what from ${vault.target} to the vault",
            command = null,
            description = "The value is read straight from the page and saved under ${vault.handle}$hosts; " +
                "$botName never sees it.$expiry",
        )
    }
    val verb = when (vault.tool) {
        "browser_fill_secret" -> "fill"
        "browser_enter_code" -> "enter a code from"
        "computer_fill_secret" -> "type"
        "http_request" -> "send"
        else -> "use"
    }
    val where = if (vault.tool == "http_request") "to ${vault.target}" else "on ${vault.target}"
    val into = when (vault.tool) {
        "http_request" -> "into the request"
        "computer_fill_secret" -> "into that window on the computer, and only if it is in front"
        else -> "into the page"
    }
    val who = vault.username?.let { "As $it. " }.orEmpty()
    return VaultApprovalText(
        title = "$botName wants to $verb $what $where",
        command = null,
        description = "${who}The value goes straight $into; $botName never sees it.$expiry",
    )
}

private fun hostOf(origin: String): String {
    val uri = runCatching { URI(origin) }.getOrNull()
    val host = uri?.host ?: return origin
    val usual = when (uri.scheme) {
        "https" -> 443
        "http" -> 80
        else -> -1
    }
    return if (uri.port == -1 || uri.port == usual) host else "$host:${uri.port}"
}

fun credentialRequestText(call: ToolCall, botName: String, now: Long): Pair<String, String> {
    val credentials = requireNotNull(call.credentials)
    return "$botName needs you on ${hostOf(credentials.origin)}" to
        "${credentials.title}. What you type is filled into the page and never shown to $botName.${expiryText(call.expiresAt, now)}"
}

fun approvalNote(note: String?, approval: String?): String? {
    if (note == null && approval != "approved" && approval != "auto" && approval != "yolo") return null
    val lead = note.orEmpty()
    val sep = if (note != null) " · " else ""
    return when (approval) {
        "approved" -> if (note != null) "$note · approved by you" else lead
        "auto" -> "$lead${sep}auto-approved"
        "yolo" -> "$lead${sep}ran without asking"
        else -> lead
    }.ifEmpty { null }
}

fun formatDuration(ms: Long): String =
    if (ms < 1000) "${max(1, ms)}ms" else String.format(Locale.ROOT, "%.1fs", ms / 1000.0)

fun formatWait(ms: Long): String {
    val seconds = (ms / 1000.0).roundToLong()
    if (seconds < 60) return "${max(1, seconds)}s"
    val minutes = seconds / 60
    if (minutes < 60) return if (seconds % 60 != 0L) "${minutes}m ${seconds % 60}s" else "${minutes}m"
    return if (minutes % 60 != 0L) "${minutes / 60}h ${minutes % 60}m" else "${minutes / 60}h"
}

fun durationText(call: ToolCall): String? {
    val duration = call.durationMs ?: return null
    val waited = call.waitedMs?.takeIf { it > 0 }?.let { " · waited ${formatWait(it)} for you" }.orEmpty()
    return formatDuration(duration) + waited
}

private val META_TOOLS = setOf("tool_search")

private fun toolkitOf(name: String, labels: ToolLabels): String =
    labels.toolkit[name] ?: MCP_NAME.find(name)?.groupValues?.get(1) ?: toolLabel(labels, name)

fun toolkitNames(calls: List<ToolCall>, labels: ToolLabels): String {
    val names = calls.filter { it.name !in META_TOOLS }.map { toolkitOf(it.name, labels) }.distinct()
    return when (names.size) {
        0 -> "tools"
        1 -> names[0]
        2 -> "${names[0]} and ${names[1]}"
        else -> "${names[0]}, ${names[1]} and ${names.size - 2} more"
    }
}

data class WorkLine(val title: String, val live: Boolean, val failed: String?, val unknown: String?, val duration: String?)

fun workLine(
    calls: List<ToolCall>,
    reasoning: String?,
    streaming: Boolean,
    startedAt: Long,
    createdAt: Long,
    labels: ToolLabels,
    now: Long,
): WorkLine? {
    if (calls.isEmpty() && reasoning.isNullOrBlank()) return null
    val failedCount = calls.count { viewOf(it).phase == ToolPhase.Failed }
    val failed = if (failedCount > 0) "· $failedCount failed" else null
    val unknownCount = calls.count { viewOf(it).phase == ToolPhase.Unknown }
    val unknown = if (unknownCount > 0) "· $unknownCount unknown" else null
    if (streaming) {
        val active = calls.lastOrNull { viewOf(it).phase.let { p -> p == ToolPhase.Pending || p == ToolPhase.Running || p == ToolPhase.Waiting } }
        return WorkLine(
            title = active?.let { stepTitle(it, labels) } ?: "Thinking…",
            live = true,
            failed = failed,
            unknown = unknown,
            duration = formatWait(max(0L, now - startedAt)),
        )
    }
    val toolTime = calls.sumOf { it.durationMs ?: 0L }
    val elapsed = max(toolTime, createdAt - startedAt)
    val title = when (calls.size) {
        0 -> "Thought"
        1 -> stepTitle(calls[0], labels)
        else -> "Used ${toolkitNames(calls, labels)} (${calls.size} actions)"
    }
    return WorkLine(title, live = false, failed = failed, unknown = unknown, duration = if (elapsed > 0) formatDuration(elapsed) else null)
}

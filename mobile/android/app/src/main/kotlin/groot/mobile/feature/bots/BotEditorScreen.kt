package groot.mobile.feature.bots

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.toMutableStateList
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.BotsState
import groot.mobile.data.api.Bot
import groot.mobile.data.api.BotDraft
import groot.mobile.data.api.Connection
import groot.mobile.data.api.Guest
import groot.mobile.data.api.Skill
import groot.mobile.data.attempt
import groot.mobile.data.tasks.AUTONOMY_LEVELS
import groot.mobile.feature.manage.VaultToggleRow
import groot.mobile.ui.brand.Dims
import groot.mobile.ui.components.Chip
import groot.mobile.ui.components.ConfirmDialog
import groot.mobile.ui.components.Disclosure
import groot.mobile.ui.components.Field
import groot.mobile.ui.components.LoadableContent
import groot.mobile.ui.components.PrimaryButton
import groot.mobile.ui.components.ScreenColumn
import groot.mobile.ui.components.ScreenScaffold
import groot.mobile.ui.components.SecondaryButton
import groot.mobile.ui.components.SectionLabel
import groot.mobile.ui.components.plural
import groot.mobile.ui.components.rememberResource
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import groot.mobile.ui.components.BotAvatar
import groot.mobile.ui.components.Avatar
import kotlinx.coroutines.delay
import androidx.compose.runtime.produceState

data class BotEditorData(val bot: Bot?, val skills: List<Skill>, val connections: List<Connection>, val guests: List<Guest>)

@Composable
fun BotEditorRoute(container: AppContainer, botId: String?, onBack: () -> Unit) {
    val bots by container.bots.state.collectAsStateWithLifecycle()
    val resource = rememberResource("bot-editor:${botId ?: "new"}") {
        coroutineScope {
            val bot = async { botId?.let { container.api.bot(it) } }
            val skills = async { attempt { container.api.skills() }.getOrDefault(emptyList()) }
            val connections = async { attempt { container.api.connections() }.getOrDefault(emptyList()) }
            val guests = async { attempt { container.api.guests() }.getOrDefault(emptyList()) }
            BotEditorData(bot.await(), skills.await(), connections.await(), guests.await())
        }
    }
    ScreenScaffold(title = if (botId == null) "New bot" else "Edit bot", onBack = onBack) {
        LoadableContent(resource) { data ->
            val pending by resource.pending.collectAsStateWithLifecycle()
            BotEditor(
                data = data,
                bots = bots,
                saving = SAVE in pending,
                deleting = DELETE in pending,
                onSave = { draft ->
                    resource.act(SAVE, "Could not save the bot.", done = onBack) {
                        val saved = if (data.bot == null) container.api.createBot(draft) else container.api.updateBot(data.bot.id, draft)
                        container.bots.refresh()
                        if (data.bot == null) container.session.selectBot(saved.id)
                    }
                },
                onDelete = {
                    resource.act(DELETE, "Could not delete the bot.", done = onBack) {
                        data.bot?.let { container.api.deleteBot(it.id) }
                        container.bots.refresh()
                    }
                },
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BotEditor(
    data: BotEditorData,
    bots: BotsState,
    onSave: (BotDraft) -> Unit,
    onDelete: () -> Unit,
    saving: Boolean = false,
    deleting: Boolean = false,
) {
    val bot = data.bot
    var name by remember { mutableStateOf(bot?.name.orEmpty()) }
    var description by remember { mutableStateOf(bot?.description.orEmpty()) }
    var prompt by remember { mutableStateOf(bot?.systemPrompt.orEmpty()) }
    var memory by remember { mutableStateOf(bot?.memoryEnabled ?: true) }
    var autonomy by remember { mutableStateOf(bot?.autonomy ?: "prepare") }
    var ownBrowser by remember { mutableStateOf(bot?.browserProfile == "own") }
    val skillIds = remember { (bot?.skillIds ?: emptyList()).toMutableStateList() }
    val connectionIds = remember { (bot?.connectionIds ?: emptyList()).toMutableStateList() }
    val guestIds = remember { (bot?.guestIds ?: emptyList()).toMutableStateList() }
    var confirmDelete by remember { mutableStateOf(false) }

    val defaultModel = bots.models.defaultModelId
    val canSave = name.isNotBlank() && (bot != null || defaultModel != null)

    val face by produceState(initialValue = name, name) {
        delay(AVATAR_PREVIEW_DELAY_MS)
        value = name
    }

    ScreenColumn {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
            if (face.isBlank()) Avatar("?", size = Dims.avatarLarge) else BotAvatar(face, size = Dims.avatarLarge)
        }
        Field(name, { name = it }, label = "Name", placeholder = "Travel Planner")
        Field(description, { description = it }, label = "Description", placeholder = "What it is for, in a line")
        Field(
            prompt,
            { prompt = it },
            label = "Instructions",
            placeholder = "How it should behave, what it knows, what to avoid",
            singleLine = false,
            minLines = 4,
            maxLines = 14,
        )

        AutonomyCard(autonomy) { autonomy = it }

        val chosen = data.skills.count { it.id in skillIds }
        val linked = data.connections.count { it.id in connectionIds }
        Disclosure(
            "More options",
            summary = listOfNotNull(
                if (memory) "Memory" else "No memory",
                if (ownBrowser) "Own browser" else null,
                if (chosen > 0) plural(chosen, "skill") else null,
                if (linked > 0) plural(linked, "connection") else null,
                data.guests.filter { it.id in guestIds }.ifEmpty { null }?.joinToString(", ", prefix = "Shared with ") { it.name ?: it.email },
            ).joinToString(" · "),
        ) {
            VaultToggleRow("Memory", "Remember what matters across chats", memory, onChange = { memory = it })
            VaultToggleRow("Its own browser", "Otherwise it shares logins with your other bots", ownBrowser, onChange = { ownBrowser = it })
            if (data.skills.isNotEmpty()) {
                SectionLabel("Skills")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
                    for (skill in data.skills) {
                        Chip(skill.name, selected = skill.id in skillIds, onClick = { if (!skillIds.remove(skill.id)) skillIds.add(skill.id) })
                    }
                }
            }
            if (data.connections.isNotEmpty()) {
                SectionLabel("Connections")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
                    for (connection in data.connections) {
                        Chip(connection.name, selected = connection.id in connectionIds, onClick = { if (!connectionIds.remove(connection.id)) connectionIds.add(connection.id) })
                    }
                }
            }
            if (data.guests.isNotEmpty()) {
                SectionLabel("Shared with")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
                    for (guest in data.guests) {
                        Chip(guest.name ?: guest.email, selected = guest.id in guestIds, onClick = { if (!guestIds.remove(guest.id)) guestIds.add(guest.id) })
                    }
                }
            }
        }

        PrimaryButton(
            text = if (bot == null) "Create bot" else "Save",
            enabled = canSave && !deleting,
            loading = saving,
            modifier = Modifier.fillMaxWidth().padding(top = S.md),
            onClick = {
                onSave(
                    BotDraft(
                        name = name.trim(),
                        description = description.trim(),
                        systemPrompt = prompt,
                        modelId = if (bot == null) defaultModel else null,
                        skillIds = skillIds.toList(),
                        connectionIds = connectionIds.toList(),
                        guestIds = guestIds.toList(),
                        memoryEnabled = memory,
                        autonomy = autonomy,
                        browserProfile = if (ownBrowser) "own" else "shared",
                    ),
                )
            },
        )
        if (bot == null && defaultModel == null) {
            Text(
                "No model yet. Add a provider in the web app under Settings, Models.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
        if (bot != null) {
            SecondaryButton("Delete bot", onClick = { confirmDelete = true }, destructive = true, enabled = !saving, loading = deleting, modifier = Modifier.fillMaxWidth())
        }
    }

    if (confirmDelete && bot != null) {
        ConfirmDialog(
            title = "Delete ${bot.name}?",
            text = "Its chats, memory and schedules go with it. This cannot be undone.",
            confirmLabel = "Delete",
            destructive = true,
            onConfirm = {
                confirmDelete = false
                onDelete()
            },
            onDismiss = { confirmDelete = false },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AutonomyCard(autonomy: String, onChange: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(S.sm)) {
        Text("Works on its own", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            for (level in AUTONOMY_LEVELS) Chip(level.label, onClick = { onChange(level.key) }, selected = autonomy == level.key)
        }
        Text(
            AUTONOMY_LEVELS.firstOrNull { it.key == autonomy }?.hint.orEmpty(),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

private const val AVATAR_PREVIEW_DELAY_MS = 400L
private const val SAVE = "save"
private const val DELETE = "delete"

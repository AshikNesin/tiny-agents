package groot.mobile.feature.manage

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.api.MemoryPage
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.components.AppCard
import groot.mobile.ui.components.Chip
import groot.mobile.ui.components.ConfirmDialog
import groot.mobile.ui.components.Field
import groot.mobile.ui.components.IconBtn
import groot.mobile.ui.components.LoadableContent
import groot.mobile.ui.components.PrimaryButton
import groot.mobile.ui.components.ScreenScaffold
import groot.mobile.ui.components.SecondaryButton
import groot.mobile.ui.components.SectionLabel
import groot.mobile.ui.components.Sheet
import groot.mobile.ui.components.rememberResource

private const val SHARED_SCOPE = "__shared__"
private const val SAVE_PAGE = "save"
private const val UNDO_PAGE = "undo"
private const val DELETE_PAGE = "delete"
private const val NEW_TOPIC = "new-topic"
private val PAGE_ACTS = setOf(SAVE_PAGE, UNDO_PAGE, DELETE_PAGE)

private val SOURCE_LABELS = mapOf(
    "user" to "You",
    "tool" to "Bot",
    "capture" to "Auto-learned",
    "dream" to "Dream",
    "undo" to "Undo",
    "migration" to "Migrated",
)

private data class EditingTarget(
    val scope: String,
    val botId: String?,
    val path: String,
    val charLimit: Int,
    val page: MemoryPage?,
)

private fun slugifyTopic(raw: String): String =
    raw.trim()
        .lowercase()
        .removeSuffix(".md")
        .replace(Regex("[^a-z0-9]+"), "-")
        .trim('-')
        .take(62)

@Composable
fun MemoryRoute(container: AppContainer, initialBotId: String?, onBack: () -> Unit) {
    val bots by container.bots.state.collectAsStateWithLifecycle()
    var selectedKey by rememberSaveable { mutableStateOf(initialBotId ?: SHARED_SCOPE) }
    val currentBot = if (selectedKey == SHARED_SCOPE) null else bots.bot(selectedKey)
    val effectiveKey = if (selectedKey != SHARED_SCOPE && currentBot == null) SHARED_SCOPE else selectedKey
    var addingTopic by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<EditingTarget?>(null) }

    val resource = rememberResource("memory-pages") { container.api.memoryPages() }
    val pending by resource.pending.collectAsStateWithLifecycle()

    ScreenScaffold(
        title = "Memory",
        subtitle = currentBot?.name ?: "Shared across all bots",
        onBack = onBack,
        actions = {
            IconBtn(AppIcons.Plus, "New topic page", onClick = { addingTopic = true })
        },
    ) {
        Column(Modifier.fillMaxSize()) {
            Row(
                Modifier
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = S.lg, vertical = S.sm),
                horizontalArrangement = Arrangement.spacedBy(S.sm),
            ) {
                Chip("Shared", selected = effectiveKey == SHARED_SCOPE, onClick = { selectedKey = SHARED_SCOPE })
                for (bot in bots.sorted) {
                    Chip(bot.name, selected = effectiveKey == bot.id, onClick = { selectedKey = bot.id })
                }
            }
            Box(Modifier.weight(1f)) {
                LoadableContent(resource) { data ->
                    val isShared = effectiveKey == SHARED_SCOPE
                    val pages = if (isShared) data.ownerPages else data.botPages[effectiveKey].orEmpty()
                    val corePath = if (isShared) "USER.md" else "MEMORY.md"
                    val coreLimit = if (isShared) data.limits.userMd else data.limits.memoryMd
                    val corePage = pages.firstOrNull { it.path == corePath }
                    val topics = pages.filter { it.path != corePath }

                    LazyColumn(
                        contentPadding = PaddingValues(S.lg),
                        verticalArrangement = Arrangement.spacedBy(S.sm),
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        item(key = "label:core") {
                            SectionLabel(if (isShared) "Shared across all bots" else "${currentBot?.name ?: "Bot"} core")
                        }
                        item(key = "core:$effectiveKey:$corePath") {
                            MemoryPageCard(
                                path = corePath,
                                page = corePage,
                                charLimit = coreLimit,
                                placeholder = if (isShared) {
                                    "Who you are, preferences, timezone, standing rules. Tap to edit."
                                } else {
                                    "Durable notes and decisions for ${currentBot?.name ?: "this bot"}. Tap to edit."
                                },
                                onClick = {
                                    editing = EditingTarget(
                                        scope = if (isShared) "owner" else "bot",
                                        botId = if (isShared) null else effectiveKey,
                                        path = corePath,
                                        charLimit = coreLimit,
                                        page = corePage,
                                    )
                                },
                            )
                        }
                        if (topics.isNotEmpty()) {
                            item(key = "label:topics") {
                                SectionLabel(if (isShared) "Shared topics" else "Topics")
                            }
                            items(topics, key = { it.id }) { topic ->
                                MemoryPageCard(
                                    path = topic.path,
                                    page = topic,
                                    charLimit = topic.charLimit,
                                    placeholder = "(empty)",
                                    onClick = {
                                        editing = EditingTarget(
                                            scope = topic.scope,
                                            botId = topic.botId,
                                            path = topic.path,
                                            charLimit = topic.charLimit,
                                            page = topic,
                                        )
                                    },
                                )
                            }
                        }
                        if (!isShared && currentBot != null && pages.any { it.content.isNotBlank() }) {
                            item(key = "dream:${currentBot.id}") {
                                SecondaryButton(
                                    "Consolidate (Dream)",
                                    loading = "dream:${currentBot.id}" in pending,
                                    onClick = {
                                        resource.act("dream:${currentBot.id}", "Could not consolidate memory.") {
                                            container.api.dreamBotMemory(currentBot.id)
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }

        editing?.let { target ->
            MemoryPageSheet(
                target = target,
                pending = pending,
                onDismiss = { editing = null },
                onSave = { content ->
                    resource.act(SAVE_PAGE, "Could not save ${target.path}.", done = { editing = null }) {
                        container.api.saveMemoryPage(
                            scope = target.scope,
                            botId = target.botId,
                            path = target.path,
                            content = content,
                            expectedRevision = target.page?.revision,
                        )
                    }
                },
                onUndo = {
                    val id = target.page?.id ?: return@MemoryPageSheet
                    resource.act(UNDO_PAGE, "Could not undo ${target.path}.", done = { editing = null }) {
                        container.api.undoMemoryPage(id)
                    }
                },
                onDelete = {
                    val id = target.page?.id ?: return@MemoryPageSheet
                    resource.act(DELETE_PAGE, "Could not delete ${target.path}.", done = { editing = null }) {
                        container.api.deleteMemoryPage(id)
                    }
                },
            )
        }

        if (addingTopic) {
            val isShared = effectiveKey == SHARED_SCOPE
            NewTopicSheet(
                scope = if (isShared) "owner" else "bot",
                scopeLabel = if (isShared) "shared across all bots" else (currentBot?.name ?: "this bot"),
                creating = NEW_TOPIC in pending,
                onDismiss = { addingTopic = false },
                onCreate = { path, content ->
                    resource.act(NEW_TOPIC, "Could not create $path.", done = { addingTopic = false }) {
                        container.api.saveMemoryPage(
                            scope = if (isShared) "owner" else "bot",
                            botId = if (isShared) null else effectiveKey,
                            path = path,
                            content = content,
                        )
                    }
                },
            )
        }
    }
}

@Composable
private fun MemoryPageCard(
    path: String,
    page: MemoryPage?,
    charLimit: Int,
    placeholder: String,
    onClick: () -> Unit,
) {
    val content = page?.content?.trim().orEmpty()
    val sourceLabel = page?.let { SOURCE_LABELS[it.lastSource] ?: it.lastSource }
    AppCard(onClick = onClick) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(
                path,
                style = MaterialTheme.typography.labelMedium,
                fontFamily = FontFamily.Monospace,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                "${content.length}/$charLimit",
                style = MaterialTheme.typography.labelSmall,
                color = if (content.length > charLimit) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (sourceLabel != null) {
            Text(
                "v${page.revision} · $sourceLabel",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Text(
            text = content.ifEmpty { placeholder },
            style = MaterialTheme.typography.bodyMedium,
            color = if (content.isNotEmpty()) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 4,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MemoryPageSheet(
    target: EditingTarget,
    pending: Set<String>,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
    onUndo: () -> Unit,
    onDelete: () -> Unit,
) {
    var content by remember(target) { mutableStateOf(target.page?.content.orEmpty()) }
    val trimmedLength = content.trim().length
    val overLimit = trimmedLength > target.charLimit
    val isCore = target.path == "USER.md" || target.path == "MEMORY.md"
    val busy = pending.any { it in PAGE_ACTS }
    val removeLabel = if (isCore) "Clear" else "Delete"
    var confirmRemove by remember(target) { mutableStateOf(false) }

    Sheet(onDismiss = onDismiss, title = target.path) {
        Text(
            "$trimmedLength / ${target.charLimit} chars",
            style = MaterialTheme.typography.labelSmall,
            color = if (overLimit) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Field(
            value = content,
            onValueChange = { content = it },
            placeholder = "- Write Markdown notes here",
            singleLine = false,
            minLines = 5,
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            PrimaryButton("Save", enabled = !busy && !overLimit && content != (target.page?.content.orEmpty()), loading = SAVE_PAGE in pending, onClick = { onSave(content) })
            if (target.page != null && target.page.revision > 1) {
                SecondaryButton("Undo", enabled = !busy, loading = UNDO_PAGE in pending, onClick = onUndo)
            }
            if (target.page != null && (!isCore || target.page.content.isNotBlank())) {
                SecondaryButton(removeLabel, destructive = true, enabled = !busy, loading = DELETE_PAGE in pending, onClick = { confirmRemove = true })
            }
        }
    }
    if (confirmRemove) {
        ConfirmDialog(
            title = "$removeLabel ${target.path}?",
            text = "Bots stop remembering what it says.",
            confirmLabel = removeLabel,
            destructive = true,
            onConfirm = {
                confirmRemove = false
                onDelete()
            },
            onDismiss = { confirmRemove = false },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NewTopicSheet(
    scope: String,
    scopeLabel: String,
    creating: Boolean,
    onDismiss: () -> Unit,
    onCreate: (path: String, content: String) -> Unit,
) {
    var name by remember { mutableStateOf("") }
    var content by remember { mutableStateOf("") }
    val slug = slugifyTopic(name)
    val prefix = if (scope == "owner") "shared" else "topics"
    val fullPath = if (slug.isNotEmpty()) "$prefix/$slug.md" else ""

    Sheet(onDismiss = onDismiss, title = "New topic page") {
        Text(
            "Loaded on demand for $scopeLabel.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Field(value = name, onValueChange = { name = it }, placeholder = "Topic name (e.g. deployment)")
        if (fullPath.isNotEmpty()) {
            Text(
                fullPath,
                style = MaterialTheme.typography.labelSmall,
                fontFamily = FontFamily.Monospace,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Field(
            value = content,
            onValueChange = { content = it },
            placeholder = "- Staging runs on port 4100",
            singleLine = false,
            minLines = 4,
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            PrimaryButton(
                "Create",
                enabled = fullPath.isNotEmpty() && content.isNotBlank(),
                loading = creating,
                onClick = { onCreate(fullPath, content.trim()) },
            )
        }
    }
}

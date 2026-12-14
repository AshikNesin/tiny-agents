package groot.mobile.feature.home

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import groot.kit.theme.S
import groot.mobile.data.BotsState
import groot.mobile.data.ViewerRole
import groot.mobile.data.api.BotListEntry
import groot.mobile.data.api.CodeThreadSummary
import groot.mobile.data.api.SessionUser
import groot.mobile.data.code.ActiveRow
import groot.mobile.data.code.activeList
import groot.mobile.data.code.starterOf
import groot.mobile.navigation.Routes
import groot.mobile.ui.brand.Accents
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.brand.Dims
import groot.mobile.ui.components.AppIcon
import groot.mobile.ui.components.Avatar
import groot.mobile.ui.components.BotAvatar
import groot.mobile.ui.components.HairlineDivider
import groot.mobile.ui.components.IconBtn
import groot.mobile.ui.components.SectionLabel
import groot.mobile.ui.components.StatusDot
import groot.mobile.ui.components.relativeTime

data class DrawerDestination(val label: String, val icon: ImageVector, val route: String)

val OWNER_DESTINATIONS: List<DrawerDestination> = listOf(
    DrawerDestination("Tasks", AppIcons.Tasks, Routes.TASKS),
    DrawerDestination("Artifacts", AppIcons.File, Routes.ARTIFACTS),
    DrawerDestination("Terminal", AppIcons.Terminal, Routes.TERMINAL),
    DrawerDestination("Computer", AppIcons.Monitor, Routes.livePage("computer")),
    DrawerDestination("Browser", AppIcons.Globe, Routes.livePage("browser")),
)

@Composable
fun AppDrawer(
    bots: BotsState,
    selectedBotId: String?,
    user: SessionUser?,
    onSelectBot: (String) -> Unit,
    onNewBot: () -> Unit,
    onNavigate: (String) -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    threads: List<CodeThreadSummary>? = null,
    now: () -> Long = System::currentTimeMillis,
) {
    var query by rememberSaveable { mutableStateOf("") }
    val searching = query.isNotBlank()
    val active = activeList(bots.sorted, if (bots.role == ViewerRole.Owner) threads.orEmpty() else emptyList())
    val shown = if (searching) bots.sorted.filter { it.name.contains(query.trim(), ignoreCase = true) } else active.idleBots
    val groups = if (searching) emptyList() else listOf("Needs you" to active.needsYou, "Working" to active.working).filter { it.second.isNotEmpty() }
    Column(
        modifier
            .width(Dims.drawerWidth)
            .fillMaxHeight()
            .background(MaterialTheme.colorScheme.surfaceContainerLow)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(start = S.md, end = S.xs, top = S.sm, bottom = S.sm),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(S.xs),
        ) {
            SearchField(query, onQuery = { query = it }, modifier = Modifier.weight(1f))
            if (bots.role == ViewerRole.Owner) IconBtn(AppIcons.Compose, "New bot", onNewBot)
        }
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(horizontal = S.sm, vertical = S.xs)) {
            if (bots.role == ViewerRole.Owner && !searching) {
                items(OWNER_DESTINATIONS, key = { "nav-${it.route}" }) { destination ->
                    val count = if (destination.route == Routes.TASKS) bots.tasksNeedingYou else 0
                    DrawerNavRow(
                        icon = destination.icon,
                        label = destination.label,
                        badge = count,
                        onClick = { onNavigate(destination.route) },
                    )
                }
                item(key = "nav-divider") { HairlineDivider(Modifier.padding(vertical = S.sm, horizontal = S.xs)) }
            }
            for ((label, rows) in groups) {
                item(key = "label-$label") { SectionLabel(label, Modifier.padding(start = S.sm, top = S.xs)) }
                items(rows, key = { row -> activeKey(row) }) { row ->
                    when (row) {
                        is ActiveRow.OfBot -> BotRow(bot = row.bot, selected = row.bot.id == selectedBotId, now = now, onClick = { onSelectBot(row.bot.id) })
                        is ActiveRow.OfThread -> DrawerThreadRow(row.thread) { onNavigate(Routes.codeThread(row.thread.id)) }
                    }
                }
            }
            if (shown.isNotEmpty()) {
                item(key = "bots-label") { SectionLabel("Bots", Modifier.padding(start = S.sm, top = S.sm)) }
            }
            if (bots.error != null && bots.bots.isEmpty()) {
                item {
                    Column(Modifier.padding(S.md), verticalArrangement = Arrangement.spacedBy(S.sm)) {
                        Text(bots.error, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(
                            "Try again",
                            style = MaterialTheme.typography.labelLarge,
                            modifier = Modifier.clickable(role = Role.Button, onClick = onRetry).padding(vertical = S.xs),
                        )
                    }
                }
            }
            items(shown, key = { it.id }) { bot ->
                BotRow(bot = bot, selected = bot.id == selectedBotId, now = now, onClick = { onSelectBot(bot.id) })
            }
            if (shown.isEmpty() && groups.isEmpty() && bots.error == null && !bots.loading) {
                item {
                    Text(
                        if (query.isBlank()) "No bots yet. Create your first one." else "No bot matches \"${query.trim()}\".",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(S.md),
                    )
                }
            }
        }
        HairlineDivider()
        Row(
            Modifier
                .fillMaxWidth()
                .clickable(role = Role.Button, onClickLabel = "Settings") { onNavigate(Routes.SETTINGS) }
                .padding(horizontal = S.md, vertical = S.md),
            horizontalArrangement = Arrangement.spacedBy(S.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Avatar(user?.name ?: user?.email ?: "?", size = Dims.avatarSmall)
            Column(Modifier.weight(1f)) {
                Text(
                    user?.name ?: user?.email.orEmpty(),
                    style = MaterialTheme.typography.bodySmall,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (bots.role == ViewerRole.Guest) Text("Guest", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            AppIcon(AppIcons.Settings, "Settings", tint = MaterialTheme.colorScheme.onSurfaceVariant, size = Dims.iconSmall)
        }
    }
}

private fun activeKey(row: ActiveRow): String = when (row) {
    is ActiveRow.OfBot -> row.bot.id
    is ActiveRow.OfThread -> "thread-${row.thread.id}"
}

@Composable
private fun DrawerNavRow(icon: ImageVector, label: String, badge: Int, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = Dims.iconButton)
            .clip(RoundedCornerShape(Dims.fieldRadius))
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = S.sm, vertical = S.xs),
        horizontalArrangement = Arrangement.spacedBy(S.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AppIcon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = Dims.iconSmall)
        Text(label, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        if (badge > 0) NeedsYouPill(badge)
    }
}

@Composable
private fun NeedsYouPill(count: Int) {
    Box(
        Modifier
            .clip(CircleShape)
            .background(Accents.warning.copy(alpha = BADGE_BG_ALPHA))
            .padding(horizontal = S.sm, vertical = S.xxs),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            count.toString(),
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Medium,
            color = Accents.warning,
            maxLines = 1,
        )
    }
}

@Composable
private fun DrawerThreadRow(row: CodeThreadSummary, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = Dims.iconButton)
            .clip(RoundedCornerShape(Dims.fieldRadius))
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = S.sm, vertical = S.xs),
        horizontalArrangement = Arrangement.spacedBy(S.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        StatusDot(if (row.working) Accents.info else Accents.warning)
        Text(
            row.title.ifBlank { "Untitled" },
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = if (row.unread) FontWeight.Medium else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        val note = if (row.statusReason == "asks you") "asks you" else starterOf(row)
        if (note != null) {
            Text(
                note,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun SearchField(query: String, onQuery: (String) -> Unit, modifier: Modifier = Modifier) {
    val style = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurface)
    val shape = RoundedCornerShape(Dims.fieldRadius)
    BasicTextField(
        value = query,
        onValueChange = onQuery,
        singleLine = true,
        textStyle = style,
        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
        modifier = modifier,
        decorationBox = { inner ->
            Row(
                Modifier
                    .height(Dims.iconButton)
                    .clip(shape)
                    .background(MaterialTheme.colorScheme.surfaceContainer)
                    .border(Dims.hairline, MaterialTheme.colorScheme.outlineVariant, shape)
                    .padding(horizontal = S.sm),
                horizontalArrangement = Arrangement.spacedBy(S.sm),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                AppIcon(AppIcons.Search, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = Dims.iconSmall)
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (query.isEmpty()) Text("Search", style = style, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    inner()
                }
            }
        },
    )
}

@Composable
private fun BotRow(bot: BotListEntry, selected: Boolean, now: () -> Long, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = Dims.iconButton)
            .clip(RoundedCornerShape(Dims.fieldRadius))
            .background(if (selected) MaterialTheme.colorScheme.surfaceContainerHigh else Color.Transparent)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = S.sm, vertical = S.xs),
        horizontalArrangement = Arrangement.spacedBy(S.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BotAvatar(bot.name, size = Dims.avatarSmall)
        Text(
            bot.name,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = if (selected || bot.unread) FontWeight.Medium else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (bot.pinnedAt != null) {
            AppIcon(AppIcons.Pin, "Pinned", tint = MaterialTheme.colorScheme.onSurfaceVariant, size = Dims.iconSmall)
        }
        when {
            bot.needsYou -> NeedsYouPill(bot.approvals + bot.questions)
            bot.replying -> StatusDot(Accents.info)
            bot.unread -> StatusDot(MaterialTheme.colorScheme.primary)
            else -> Text(
                relativeTime(bot.lastActivityAt, now()),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

private const val BADGE_BG_ALPHA: Float = 0.16f

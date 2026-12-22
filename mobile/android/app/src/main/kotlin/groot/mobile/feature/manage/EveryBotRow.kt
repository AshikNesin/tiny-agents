package groot.mobile.feature.manage

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import groot.kit.theme.S
import groot.mobile.data.api.BotListEntry
import groot.mobile.ui.components.Chip

@Composable
internal fun EveryBotRow(checked: Boolean, onCheckedChange: (Boolean) -> Unit, enabled: Boolean = true) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(S.md), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Every bot", style = MaterialTheme.typography.bodyMedium)
            Text(
                "Bots you make later get it too.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Switch(checked = checked, onCheckedChange = onCheckedChange, enabled = enabled)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BotAccess(
    allBots: Boolean,
    bots: List<BotListEntry>,
    chosen: List<String>,
    onAllBots: (Boolean) -> Unit,
    onToggle: (BotListEntry) -> Unit,
    enabled: Boolean = true,
) {
    EveryBotRow(checked = allBots, onCheckedChange = onAllBots, enabled = enabled)
    if (allBots && bots.all { it.id in chosen }) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
        for (bot in bots) Chip(bot.name, selected = bot.id in chosen, enabled = enabled, onClick = { onToggle(bot) })
    }
}

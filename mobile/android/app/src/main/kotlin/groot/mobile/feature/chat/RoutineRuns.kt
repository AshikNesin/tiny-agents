package groot.mobile.feature.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import groot.kit.theme.S
import groot.mobile.data.api.RoutineRunCard
import groot.mobile.data.api.RoutineRunStatus
import groot.mobile.data.api.UNKNOWN_NOTE
import groot.mobile.ui.brand.Accents
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.brand.Dims
import groot.mobile.ui.components.AppIcon
import groot.mobile.ui.components.Markdown
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val ROUTINE_ZONE: ZoneId = ZoneId.of("Asia/Kolkata")
private val TIME_OF_DAY: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

internal fun runStatusWord(status: RoutineRunStatus): String = when (status) {
    RoutineRunStatus.Running -> "running"
    RoutineRunStatus.Delivered -> "sent you a message"
    RoutineRunStatus.Quiet -> "nothing new"
    RoutineRunStatus.NeedsYou -> "needs you"
    RoutineRunStatus.Skipped -> "skipped"
    RoutineRunStatus.Cancelled -> "cancelled"
    RoutineRunStatus.Failed -> "failed"
    RoutineRunStatus.Unknown -> UNKNOWN_NOTE
}

private enum class RunTrouble { None, Failed, Blocked, Unknown }

private fun troubleOf(run: RoutineRunCard): RunTrouble = when (run.status) {
    RoutineRunStatus.Running, RoutineRunStatus.Delivered, RoutineRunStatus.Quiet, RoutineRunStatus.Skipped, RoutineRunStatus.Cancelled -> RunTrouble.None
    RoutineRunStatus.Failed -> RunTrouble.Failed
    RoutineRunStatus.NeedsYou -> RunTrouble.Blocked
    RoutineRunStatus.Unknown -> RunTrouble.Unknown
}

internal fun runTime(run: RoutineRunCard): String = TIME_OF_DAY.format(Instant.ofEpochMilli(run.finishedAt).atZone(ROUTINE_ZONE))

internal data class RunsSummary(
    val title: String,
    val outcome: String,
    val failed: Int,
    val blocked: Int,
    val unknown: Int,
    val time: String,
) {
    val text: String
        get() = listOfNotNull(title, outcome, time, failedText, blockedText, unknownText).joinToString(" \u00b7 ")

    val failedText: String? get() = if (failed > 0) "$failed failed" else null
    val blockedText: String? get() = if (blocked > 0) "$blocked need${if (blocked == 1) "s" else ""} you" else null
    val unknownText: String? get() = if (unknown > 0) "$unknown unknown" else null
}

internal fun runsSummary(runs: List<RoutineRunCard>): RunsSummary {
    val latest = runs.maxBy { it.finishedAt }
    val names = runs.map { it.routineName }.toSet()
    val single = runs.size == 1
    fun count(trouble: RunTrouble) = if (single) 0 else runs.count { troubleOf(it) == trouble }
    return RunsSummary(
        title = if (names.size == 1) latest.routineName else "${names.size} schedules",
        outcome = if (single) runStatusWord(latest.status) else "ran ${runs.size}×",
        failed = count(RunTrouble.Failed),
        blocked = count(RunTrouble.Blocked),
        unknown = count(RunTrouble.Unknown),
        time = (if (single) "" else "last ") + runTime(latest),
    )
}

@Composable
fun RoutineRunsLine(runs: List<RoutineRunCard>, modifier: Modifier = Modifier) {
    if (runs.isEmpty()) return
    val summary = runsSummary(runs)
    val latest = runs.maxBy { it.finishedAt }
    var open by rememberSaveable(runs.first().id) { mutableStateOf(false) }
    var showAll by rememberSaveable(runs.first().id) { mutableStateOf(false) }
    val chevron by animateFloatAsState(if (open) HALF_TURN else 0f, label = "routine-runs-chevron")
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val singleColor = statusColor(latest).takeIf { runs.size == 1 }

    Column(modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(S.xs)) {
        Column(
            Modifier
                .clip(RoundedCornerShape(Dims.fieldRadius))
                .clickable(role = Role.Button, onClickLabel = if (open) "Hide schedule runs" else "Show schedule runs") { open = !open }
                .semantics(mergeDescendants = true) { contentDescription = summary.text }
                .padding(horizontal = S.md, vertical = S.xs),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(S.xxs),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(S.xs), verticalAlignment = Alignment.CenterVertically) {
                AppIcon(AppIcons.Clock, null, tint = muted, size = Dims.iconSmall)
                Text(
                    summary.title,
                    style = MaterialTheme.typography.labelMedium,
                    color = muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Dot()
                Text(summary.outcome, style = MaterialTheme.typography.labelMedium, color = singleColor ?: muted, maxLines = 1)
                Dot()
                Text(summary.time, style = MaterialTheme.typography.labelMedium, color = muted, maxLines = 1)
                AppIcon(AppIcons.ChevronDown, null, tint = muted, size = Dims.iconSmall, modifier = Modifier.rotate(chevron))
            }
            val troubles = listOfNotNull(
                summary.failedText?.let { it to MaterialTheme.colorScheme.error },
                summary.blockedText?.let { it to Accents.warningText },
                summary.unknownText?.let { it to muted },
            )
            if (troubles.isNotEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy(S.xs), verticalAlignment = Alignment.CenterVertically) {
                    troubles.forEachIndexed { index, (text, color) ->
                        if (index > 0) Dot()
                        Text(text, style = MaterialTheme.typography.labelMedium, color = color, maxLines = 1)
                    }
                }
            }
        }
        AnimatedVisibility(open) {
            val newestFirst = runs.sortedByDescending { it.finishedAt }
            val shown = if (showAll) newestFirst else firstShown(newestFirst)
            val showName = runs.map { it.routineName }.toSet().size > 1
            Column(
                Modifier
                    .widthIn(max = Dims.bubbleMaxWidth)
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(Dims.cardRadius))
                    .background(MaterialTheme.colorScheme.surfaceContainerLow)
                    .padding(horizontal = S.lg, vertical = S.md),
                verticalArrangement = Arrangement.spacedBy(S.md),
            ) {
                for (run in shown) RunDetail(run, showName)
                val hidden = newestFirst.size - shown.size
                if (hidden > 0) {
                    Text(
                        "Show $hidden earlier",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier
                            .clip(RoundedCornerShape(Dims.fieldRadius))
                            .clickable(role = Role.Button) { showAll = true }
                            .padding(vertical = S.xs),
                    )
                }
            }
        }
    }
}

@Composable
private fun RunDetail(run: RoutineRunCard, showName: Boolean) {
    Column(verticalArrangement = Arrangement.spacedBy(S.xs)) {
        Row(horizontalArrangement = Arrangement.spacedBy(S.xs), verticalAlignment = Alignment.CenterVertically) {
            val muted = MaterialTheme.colorScheme.onSurfaceVariant
            val head = buildList {
                add(runTime(run))
                if (showName) add(run.routineName)
            }.joinToString(" · ")
            Text("$head ·", style = MaterialTheme.typography.labelSmall, color = muted)
            Text(runStatusWord(run.status), style = MaterialTheme.typography.labelSmall, color = statusColor(run) ?: muted)
            if (run.trigger == "manual") Text("· run now", style = MaterialTheme.typography.labelSmall, color = muted)
        }
        run.output?.takeIf { it.isNotBlank() }?.let { Markdown(it) }
        run.error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = if (troubleOf(run) == RunTrouble.Blocked) Accents.warningText else MaterialTheme.colorScheme.error) }
    }
}

internal fun firstShown(newestFirst: List<RoutineRunCard>): List<RoutineRunCard> =
    newestFirst.filterIndexed { index, run -> index < FIRST_SHOWN || troubleOf(run) != RunTrouble.None }

@Composable
private fun statusColor(run: RoutineRunCard): Color? = when (troubleOf(run)) {
    RunTrouble.Blocked -> Accents.warning
    RunTrouble.Failed -> MaterialTheme.colorScheme.error
    RunTrouble.Unknown, RunTrouble.None -> null
}

@Composable
private fun Dot() {
    Text("·", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

private const val HALF_TURN = 180f

private const val FIRST_SHOWN = 5

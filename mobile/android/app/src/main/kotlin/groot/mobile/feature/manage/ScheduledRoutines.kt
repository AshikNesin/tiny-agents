package groot.mobile.feature.manage

import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.api.BotListEntry
import groot.mobile.data.api.Routine
import groot.mobile.data.api.RoutineRun
import groot.mobile.data.attempt
import groot.mobile.ui.brand.Accents
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.components.AppCard
import groot.mobile.ui.components.Chip
import groot.mobile.ui.components.ConfirmDialog
import groot.mobile.ui.components.DateField
import groot.mobile.ui.components.EmptyState
import groot.mobile.ui.components.Field
import groot.mobile.ui.components.Loadable
import groot.mobile.ui.components.LoadableContent
import groot.mobile.ui.components.ResourceViewModel
import groot.mobile.ui.components.PrimaryButton
import groot.mobile.ui.components.SecondaryButton
import groot.mobile.ui.components.SectionLabel
import groot.mobile.ui.components.Sheet
import groot.mobile.ui.components.StatusDot
import groot.mobile.ui.components.TimeField
import groot.mobile.ui.components.dateTime
import groot.mobile.ui.components.upcoming
import java.time.LocalDate
import java.time.ZoneId

data class RoutineListActions(
    val canCreate: Boolean,
    val onCreate: () -> Unit,
    val onOpen: (Routine) -> Unit,
    val onRetry: () -> Unit,
)

sealed interface RoutineSheetState {
    data class Open(val routine: Routine) : RoutineSheetState

    data class Form(val routine: Routine?) : RoutineSheetState
}

@Composable
internal fun ScheduledList(state: Loadable<List<Routine>>, actions: RoutineListActions) {
    LoadableContent(state, actions.onRetry) { routines ->
        if (routines.isEmpty()) {
            EmptyState(
                "Nothing scheduled",
                icon = AppIcons.Clock,
                body = "Have a bot do something at set times, like a morning summary.",
                actionLabel = if (actions.canCreate) "New schedule" else null,
                onAction = actions.onCreate,
            )
        } else {
            LazyColumn(contentPadding = PaddingValues(S.lg), verticalArrangement = Arrangement.spacedBy(S.sm), modifier = Modifier.fillMaxSize()) {
                items(routines, key = { it.id }) { routine -> RoutineCard(routine, onClick = { actions.onOpen(routine) }) }
            }
        }
    }
}

@Composable
internal fun RoutineSheets(
    container: AppContainer,
    resource: ResourceViewModel<List<Routine>>,
    bots: List<BotListEntry>,
    sheet: RoutineSheetState?,
    onSheet: (RoutineSheetState?) -> Unit,
) {
    val pending by resource.pending.collectAsStateWithLifecycle()
    when (sheet) {
        null -> Unit
        is RoutineSheetState.Open -> {
            val routine = sheet.routine
            var chosen by remember(routine.id) { mutableStateOf<RoutineAct?>(null) }
            val act: (RoutineAct, String, suspend () -> Unit) -> Unit = { which, failure, block ->
                resource.act(routineKey(routine), failure, done = { onSheet(null) }) {
                    chosen = which
                    block()
                }
            }
            RoutineSheet(
                routine = routine,
                loadRuns = { container.api.routineRuns(routine.id) },
                busy = chosen.takeIf { routineKey(routine) in pending },
                actions = RoutineSheetActions(
                    onDismiss = { onSheet(null) },
                    onEdit = { onSheet(RoutineSheetState.Form(routine)) },
                    onRun = {
                        act(RoutineAct.Run, "Could not run the schedule.") {
                            container.api.runRoutine(routine.id)
                            container.notices.show("Run started")
                        }
                    },
                    onPause = { act(RoutineAct.Pause, "Could not pause the schedule.") { container.api.pauseRoutine(routine.id) } },
                    onResume = { act(RoutineAct.Resume, "Could not resume the schedule.") { container.api.resumeRoutine(routine.id) } },
                    onDelete = { act(RoutineAct.Delete, "Could not delete the schedule.") { container.api.deleteRoutine(routine.id) } },
                ),
            )
        }
        is RoutineSheetState.Form -> {
            val routine = sheet.routine
            RoutineForm(
                routine = routine,
                bots = bots,
                saving = ROUTINE_FORM in pending,
                onDismiss = { onSheet(null) },
                onSave = { botId, name, prompt, form ->
                    val schedule = form.toSchedule() ?: return@RoutineForm
                    resource.act(ROUTINE_FORM, "Could not save the schedule.", done = { onSheet(null) }) {
                        if (routine == null) {
                            container.api.createRoutine(botId, name, prompt, schedule)
                        } else {
                            container.api.updateRoutine(routine.id, botId, name, prompt, schedule)
                        }
                    }
                },
            )
        }
    }
}

private const val ROUTINE_ASKS_AFTER = 2

internal fun routineAsks(routine: Routine): Boolean {
    val trouble = routine.lastTrouble ?: return false
    return routine.enabled && routine.blockedStreak > 0 && (trouble.needsYou || routine.blockedStreak >= ROUTINE_ASKS_AFTER)
}

internal fun routineLine(routine: Routine, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): String? {
    val next = routine.nextRunAt?.let { "Next run ${upcoming(it, now, zone)}" }
    val trouble = routine.lastTrouble
    return when {
        routine.state == "paused" -> "Paused"
        routine.state == "done" -> "Done"
        routine.state == "auto_paused" -> routine.pausedReason
        routineAsks(routine) -> listOfNotNull("In Needs you", next).joinToString(" · ")
        trouble != null && routine.blockedStreak > 0 -> {
            val failed = "Failed once ${upcoming(trouble.at, now, zone).replace(Regex("^today "), "at ")}"
            routine.nextRunAt?.let { "$failed · runs again ${upcoming(it, now, zone)}" } ?: failed
        }
        else -> next
    }
}

@Composable
private fun RoutineCard(routine: Routine, onClick: () -> Unit) {
    AppCard(onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(S.sm)) {
            StatusDot(
                when {
                    routine.state == "auto_paused" || routineAsks(routine) -> Accents.warning
                    routine.enabled -> Accents.success
                    else -> MaterialTheme.colorScheme.outline
                },
            )
            Text(routine.name, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(routine.botName, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Text(
            listOfNotNull(scheduleText(routine.scheduleDescription), routineLine(routine)).joinToString(" · "),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = S.xs),
        )
    }
}

internal fun scheduleText(description: String, zone: ZoneId = ZoneId.systemDefault()): String = description.removeSuffix(" (${zone.id})")

internal enum class RoutineAct { Run, Pause, Resume, Delete }

private const val ROUTINE_FORM = "routine-form"

private fun routineKey(routine: Routine): String = "routine:${routine.id}"

data class RoutineSheetActions(
    val onDismiss: () -> Unit,
    val onEdit: () -> Unit,
    val onRun: () -> Unit,
    val onPause: () -> Unit,
    val onResume: () -> Unit,
    val onDelete: () -> Unit,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun RoutineSheet(routine: Routine, loadRuns: suspend () -> List<RoutineRun>, actions: RoutineSheetActions, busy: RoutineAct? = null) {
    val list by produceState<List<RoutineRun>?>(null, routine.id) { value = attempt { loadRuns() }.getOrDefault(emptyList()) }
    var confirmDelete by remember { mutableStateOf(false) }
    if (confirmDelete) {
        ConfirmDialog(
            title = "Delete ${routine.name}?",
            text = "The schedule and its run history are permanently deleted.",
            confirmLabel = "Delete",
            destructive = true,
            onConfirm = {
                confirmDelete = false
                actions.onDelete()
            },
            onDismiss = { confirmDelete = false },
        )
        return
    }
    Sheet(onDismiss = actions.onDismiss, title = routine.name) {
        Text(routine.prompt, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 6, overflow = TextOverflow.Ellipsis)
        Text("${scheduleText(routine.scheduleDescription)} · ${routine.botName}", style = MaterialTheme.typography.labelMedium)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            PrimaryButton("Run now", onClick = actions.onRun, loading = busy == RoutineAct.Run, enabled = busy == null)
            if (routine.enabled) {
                SecondaryButton("Pause", onClick = actions.onPause, loading = busy == RoutineAct.Pause, enabled = busy == null)
            } else {
                SecondaryButton("Resume", onClick = actions.onResume, loading = busy == RoutineAct.Resume, enabled = busy == null)
            }
            SecondaryButton("Edit", onClick = actions.onEdit, enabled = busy == null)
            SecondaryButton("Delete", destructive = true, onClick = { confirmDelete = true }, loading = busy == RoutineAct.Delete, enabled = busy == null)
        }
        SectionLabel("Recent runs")
        val runs = list
        when {
            runs == null -> Text("Loading", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            runs.isEmpty() -> Text("It has not run yet.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            else -> for (run in runs.take(MAX_RUNS)) {
                Column {
                    Text("${dateTime(run.scheduledFor)} · ${run.status}", style = MaterialTheme.typography.bodyMedium)
                    (run.error ?: run.output)?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RoutineForm(
    routine: Routine?,
    bots: List<BotListEntry>,
    saving: Boolean,
    onDismiss: () -> Unit,
    onSave: (botId: String, name: String, prompt: String, form: ScheduleForm) -> Unit,
) {
    var botId by remember { mutableStateOf(routine?.botId ?: bots.firstOrNull()?.id.orEmpty()) }
    var name by remember { mutableStateOf(routine?.name.orEmpty()) }
    var prompt by remember { mutableStateOf(routine?.prompt.orEmpty()) }
    var form by remember { mutableStateOf(routine?.let { ScheduleForm.of(it.schedule) } ?: ScheduleForm()) }
    Sheet(onDismiss = onDismiss, title = if (routine == null) "New schedule" else "Edit schedule") {
        Field(name, { name = it }, label = "Name", placeholder = "Morning summary")
        Field(prompt, { prompt = it }, label = "Prompt", placeholder = "What the bot should do each time", singleLine = false, minLines = 3)
        SectionLabel("Bot")
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            for (bot in bots) Chip(bot.name, selected = bot.id == botId, onClick = { botId = bot.id })
        }
        SectionLabel("When")
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            for (kind in ScheduleForm.Kind.entries) Chip(kind.label, selected = form.kind == kind, onClick = { form = form.copy(kind = kind, date = form.date.ifBlank { LocalDate.now().plusDays(1).toString() }) })
        }
        when (form.kind) {
            ScheduleForm.Kind.Daily, ScheduleForm.Kind.Weekdays -> TimeField("Time", form.time, { form = form.copy(time = it) })
            ScheduleForm.Kind.Weekly -> {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(S.xs), verticalArrangement = Arrangement.spacedBy(S.xs)) {
                    ScheduleForm.WEEKDAYS.forEachIndexed { index, day -> Chip(day, selected = form.weekday == index, onClick = { form = form.copy(weekday = index) }) }
                }
                TimeField("Time", form.time, { form = form.copy(time = it) })
            }
            ScheduleForm.Kind.Interval -> FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
                for ((label, minutes) in INTERVALS) Chip(label, selected = form.minutes == minutes, onClick = { form = form.copy(minutes = minutes) })
            }
            ScheduleForm.Kind.Once -> {
                DateField("Date", form.date, { form = form.copy(date = it) })
                TimeField("Time", form.time, { form = form.copy(time = it) })
            }
            ScheduleForm.Kind.Cron -> Field(form.cron, { form = form.copy(cron = it) }, label = "Cron expression", placeholder = "0 9 * * 1-5", monospace = true)
        }
        form.error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
        PrimaryButton(
            "Save",
            enabled = name.isNotBlank() && prompt.isNotBlank() && botId.isNotEmpty() && form.error == null,
            loading = saving,
            onClick = { onSave(botId, name.trim(), prompt.trim(), form) },
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

private val INTERVALS = listOf("15 min" to 15, "30 min" to 30, "1 hour" to 60, "2 hours" to 120, "4 hours" to 240, "6 hours" to 360, "12 hours" to 720, "24 hours" to 1440)
private const val MAX_RUNS = 8

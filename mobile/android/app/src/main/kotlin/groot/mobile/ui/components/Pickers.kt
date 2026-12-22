package groot.mobile.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import groot.kit.theme.S
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.brand.Dims
import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale

private val CLOCK = DateTimeFormatter.ofPattern("H:mm")

private fun clockOrNull(value: String): LocalTime? = try {
    LocalTime.parse(value.trim(), CLOCK)
} catch (_: DateTimeException) {
    null
}

private fun dateOrNull(value: String): LocalDate? = try {
    LocalDate.parse(value.trim())
} catch (_: DateTimeException) {
    null
}

private fun LocalDate.utcMillis(): Long = atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

@Composable
private fun PickField(label: String, text: String, icon: ImageVector, modifier: Modifier, onClick: () -> Unit) {
    val shape = RoundedCornerShape(Dims.fieldRadius)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(S.xs)) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(
            Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = S.touchTarget)
                .clip(shape)
                .background(MaterialTheme.colorScheme.surfaceContainer)
                .border(Dims.hairline, MaterialTheme.colorScheme.outlineVariant, shape)
                .clickable(role = Role.Button, onClickLabel = "Change $label", onClick = onClick)
                .padding(horizontal = S.lg, vertical = S.md),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(text, style = MaterialTheme.typography.bodyLarge)
            AppIcon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = Dims.iconSmall)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TimeField(label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    PickField(label, value.ifBlank { "Pick a time" }, AppIcons.Clock, modifier) { open = true }
    if (!open) return
    val start = clockOrNull(value) ?: LocalTime.of(9, 0)
    val state = rememberTimePickerState(initialHour = start.hour, initialMinute = start.minute, is24Hour = true)
    AlertDialog(
        onDismissRequest = { open = false },
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
        title = { Text(label, style = MaterialTheme.typography.titleMedium) },
        text = { TimePicker(state) },
        confirmButton = {
            TextButton(onClick = {
                open = false
                onChange("%02d:%02d".format(Locale.ROOT, state.hour, state.minute))
            }) { Text("Set") }
        },
        dismissButton = { TextButton(onClick = { open = false }) { Text("Cancel") } },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateField(label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    val picked = dateOrNull(value)
    PickField(label, picked?.let { DateTimeFormatter.ofPattern("EEE d MMM yyyy", Locale.getDefault()).format(it) } ?: "Pick a date", AppIcons.Calendar, modifier) { open = true }
    if (!open) return
    val today = remember { LocalDate.now().utcMillis() }
    val state = rememberDatePickerState(
        initialSelectedDateMillis = picked?.utcMillis() ?: today,
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long) = utcTimeMillis >= today
        },
    )
    val colors = DatePickerDefaults.colors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
    DatePickerDialog(
        onDismissRequest = { open = false },
        confirmButton = {
            TextButton(onClick = {
                open = false
                state.selectedDateMillis?.let { onChange(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString()) }
            }) { Text("Set") }
        },
        dismissButton = { TextButton(onClick = { open = false }) { Text("Cancel") } },
        colors = colors,
    ) { DatePicker(state, colors = colors) }
}

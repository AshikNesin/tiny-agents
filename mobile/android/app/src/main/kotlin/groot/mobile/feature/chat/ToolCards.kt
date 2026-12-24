package groot.mobile.feature.chat

import android.graphics.Bitmap
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import groot.kit.theme.S
import groot.mobile.data.ImageStore
import groot.mobile.data.OwnerChoice
import groot.mobile.data.artifactLink
import groot.mobile.data.chat.ApprovalFact
import groot.mobile.data.chat.gatedCall
import groot.mobile.data.chat.previewFacts
import groot.mobile.data.chat.toolAskLabel
import groot.mobile.feature.artifacts.artifactIcon
import groot.mobile.data.api.OwnerAnswer
import groot.mobile.data.api.OwnerQuestion
import groot.mobile.data.api.ToolCall
import groot.mobile.data.chat.ToolCard
import groot.mobile.data.chat.ToolLabels
import groot.mobile.data.chat.ToolPhase
import groot.mobile.data.chat.WorkLine
import groot.mobile.data.chat.approvalNote
import groot.mobile.data.chat.approvalText
import groot.mobile.data.chat.argSummary
import groot.mobile.data.chat.credentialRequestText
import groot.mobile.data.chat.durationText
import groot.mobile.data.chat.stepTitle
import groot.mobile.data.chat.vaultApprovalText
import groot.mobile.data.chat.viewOf
import groot.mobile.data.chat.wentWrong
import groot.mobile.data.chat.workLine
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.brand.Dims
import groot.mobile.ui.components.AppCard
import groot.mobile.ui.components.AppIcon
import groot.mobile.ui.components.Chip
import groot.mobile.ui.components.Field
import groot.mobile.ui.components.LocalContainer
import groot.mobile.ui.components.PrimaryButton
import groot.mobile.ui.components.SecondaryButton
import kotlinx.coroutines.delay

class ChatActions(
    val botName: String,
    val labels: ToolLabels,
    val askOnlyTools: Set<String>,
    val readOnly: Boolean,
    val now: () -> Long,
    val onDecide: (taskId: Int, approved: Boolean, alwaysAllow: String?, grant: Boolean) -> Unit,
    val onAnswer: (taskId: Int, answers: List<OwnerAnswer>?) -> Unit,
    val onOpenCredentials: (ToolCall) -> Unit,
    val onCancelCredentials: (taskId: Int) -> Unit,
    val onOpenComputer: () -> Unit,
    val onOpenLink: (String) -> Unit,
    val onAllowEveryBot: ((taskId: Int, tool: String) -> Unit)? = null,
    val toolImages: ToolImageSource? = null,
    val settling: Map<Int, OwnerChoice> = emptyMap(),
)

data class ToolImageSource(val botId: String)

@Composable
private fun rememberToolImage(source: ToolImageSource, callId: String): Bitmap? {
    val images = LocalContainer.current.images
    val key = ImageStore.toolImageKey(source.botId, callId)
    val bitmap by produceState(initialValue = images.cached(key), key) {
        if (value == null) value = images.toolImage(source.botId, callId)
    }
    return bitmap
}

@Composable
private fun ToolShot(call: ToolCall, actions: ChatActions) {
    val source = actions.toolImages ?: return
    if (!call.image) return
    val bitmap = rememberToolImage(source, call.id) ?: return
    Image(
        bitmap = bitmap.asImageBitmap(),
        contentDescription = "Screenshot",
        contentScale = ContentScale.Crop,
        alignment = Alignment.TopCenter,
        modifier = Modifier
            .size(width = Dims.tile, height = Dims.avatarSmall)
            .clip(RoundedCornerShape(Dims.fieldRadius / 2))
            .border(Dims.hairline, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(Dims.fieldRadius / 2)),
    )
}

@Composable
fun WorkSummary(
    calls: List<ToolCall>,
    reasoning: String?,
    streaming: Boolean,
    startedAt: Long,
    createdAt: Long,
    actions: ChatActions,
    modifier: Modifier = Modifier,
) {
    val steps = calls.filter { viewOf(it, actions.readOnly).card == null }
    val cards = calls.filter { viewOf(it, actions.readOnly).card != null }
    val thought = reasoning?.takeIf { it.isNotBlank() }
    var now by remember { mutableLongStateOf(actions.now()) }
    LaunchedEffect(streaming) {
        while (streaming) {
            now = actions.now()
            delay(TICK_MS)
        }
    }
    val line = workLine(steps, thought, streaming, startedAt, createdAt, actions.labels, now)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(S.xs)) {
        if (line != null) WorkLineRow(line, steps, thought, streaming, actions)
        for (call in cards) ToolStepRow(call, actions)
    }
}

@Composable
private fun WorkLineRow(line: WorkLine, steps: List<ToolCall>, thought: String?, streaming: Boolean, actions: ChatActions) {
    var open by rememberSaveable(steps.firstOrNull()?.id, thought != null) { mutableStateOf(false) }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val lastShot = steps.lastOrNull { it.image }
    Column(Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(Dims.fieldRadius))
                .clickable(role = Role.Button, onClickLabel = "Show steps") { open = !open }
                .padding(vertical = S.xs),
            horizontalArrangement = Arrangement.spacedBy(S.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (line.live) CircularProgressIndicator(Modifier.size(Dims.iconSmall), color = muted, strokeWidth = Dims.stroke)
            Text(
                listOfNotNull(line.title, line.failed, line.unknown, line.duration).joinToString(" "),
                style = MaterialTheme.typography.bodySmall,
                color = muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false),
            )
            AppIcon(if (open) AppIcons.ChevronUp else AppIcons.ChevronDown, null, tint = muted, size = Dims.iconSmall)
            if (lastShot != null) ToolShot(lastShot, actions)
        }
        if (steps.isEmpty() && thought != null) {
            ThoughtText(thought, open)
            return@Column
        }
        AnimatedVisibility(open) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(Dims.fieldRadius))
                    .border(Dims.hairline, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(Dims.fieldRadius))
                    .padding(horizontal = S.md, vertical = S.xs),
            ) {
                if (thought != null) ThoughtRow(thought, streaming)
                for (call in steps) TraceLine(call, stepTitle(call, actions.labels), actions)
            }
        }
    }
}

@Composable
private fun ThoughtRow(text: String, live: Boolean) {
    var open by rememberSaveable(text.length > 0) { mutableStateOf(false) }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.clip(RoundedCornerShape(Dims.fieldRadius)).clickable(role = Role.Button) { open = !open }.padding(vertical = S.xs),
            horizontalArrangement = Arrangement.spacedBy(S.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(if (live) "Thinking…" else "Thought", style = MaterialTheme.typography.bodySmall, color = muted)
            AppIcon(if (open) AppIcons.ChevronUp else AppIcons.ChevronDown, null, tint = muted, size = Dims.iconSmall)
        }
        ThoughtText(text, open)
    }
}

@Composable
private fun ColumnScope.ThoughtText(text: String, open: Boolean) {
    AnimatedVisibility(open) {
        Text(
            text.trim(),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = S.xs),
        )
    }
}

private const val TICK_MS = 1000L

@Composable
private fun ToolStepRow(call: ToolCall, actions: ChatActions) {
    val view = viewOf(call, actions.readOnly)
    when (view.card) {
        ToolCard.Approval -> ApprovalCard(call, actions)
        ToolCard.VaultApproval -> VaultApprovalCard(call, actions)
        ToolCard.Credentials -> CredentialsCard(call, actions)
        ToolCard.Takeover -> TakeoverCard(call, actions)
        ToolCard.Question -> QuestionCard(call, actions)
        ToolCard.AskedQuestions -> AskedQuestions(call, view.note)
        ToolCard.BotHandoff -> TraceLine(
            call = call,
            title = "Messaged ${(call.args["to"] as? String) ?: (call.args["bot"] as? String) ?: "another bot"}",
            actions = actions,
        )
        ToolCard.CodeHandoff -> CodeHandoffCard(call)
        ToolCard.Artifact -> ArtifactToolCard(call, actions)
        null -> TraceLine(call, stepTitle(call, actions.labels), actions)
    }
}

@Composable
private fun TraceLine(call: ToolCall, title: String, actions: ChatActions) {
    val view = viewOf(call, actions.readOnly)
    var open by rememberSaveable(call.id, call.name) { mutableStateOf(false) }
    val note = approvalNote(view.note, call.approval)
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(Dims.fieldRadius))
                .clickable(enabled = call.output != null, role = Role.Button, onClickLabel = "Show output") { open = !open }
                .padding(vertical = S.xs),
            horizontalArrangement = Arrangement.spacedBy(S.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            when (view.phase) {
                ToolPhase.Pending, ToolPhase.Running ->
                    CircularProgressIndicator(Modifier.size(Dims.iconSmall), color = muted, strokeWidth = Dims.stroke)
                ToolPhase.Waiting -> AppIcon(AppIcons.Clock, null, tint = muted, size = Dims.iconSmall)
                ToolPhase.Done -> AppIcon(AppIcons.Check, null, tint = muted, size = Dims.iconSmall)
                ToolPhase.Failed -> AppIcon(
                    if (wentWrong(call.status)) AppIcons.Alert else AppIcons.Ban,
                    null,
                    tint = if (wentWrong(call.status)) MaterialTheme.colorScheme.error else muted,
                    size = Dims.iconSmall,
                )
                ToolPhase.Unknown -> AppIcon(AppIcons.Alert, null, tint = muted, size = Dims.iconSmall)
            }
            Text(
                text = listOfNotNull(title, note, durationText(call)).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = muted,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false),
            )
            if (call.output != null) {
                AppIcon(if (open) AppIcons.ChevronUp else AppIcons.ChevronDown, null, tint = muted, size = Dims.iconSmall)
            }
            ToolShot(call, actions)
        }
        AnimatedVisibility(open && call.output != null) {
            Text(
                call.output.orEmpty(),
                style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                color = muted,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(Dims.fieldRadius))
                    .background(MaterialTheme.colorScheme.surfaceContainer)
                    .padding(S.md),
            )
        }
    }
}

@Composable
private fun CardFrame(content: @Composable () -> Unit) {
    AppCard(
        modifier = Modifier
            .padding(vertical = S.xs)
            .border(Dims.hairline, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(Dims.cardRadius)),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(S.md)) { content() }
    }
}

@Composable
private fun CardTitle(text: String) {
    Text(text, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
}

@Composable
private fun CardBody(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun FactRow(fact: ApprovalFact) {
    Column {
        Text(fact.label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(fact.value, style = MaterialTheme.typography.bodyMedium)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ApprovalCard(call: ToolCall, actions: ChatActions) {
    val taskId = call.taskId ?: return
    val chosen = actions.settling[taskId]
    val gated = gatedCall(call).name
    val text = remember(call, actions.botName, actions.labels) { approvalText(call, actions.botName, actions.labels) }
    var expanded by rememberSaveable(taskId) { mutableStateOf(false) }
    CardFrame {
        CardTitle(text.title)
        for (fact in text.facts) FactRow(fact)
        if (text.foldedPayload != null) {
            Text(
                text.foldedPayload,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = if (expanded) Int.MAX_VALUE else 4,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                if (expanded) "Show less" else "Read more",
                style = MaterialTheme.typography.labelMedium,
                modifier = Modifier.clickable(role = Role.Button) { expanded = !expanded },
            )
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            PrimaryButton("Approve", onClick = { actions.onDecide(taskId, true, null, false) }, loading = chosen == OwnerChoice.Approve, enabled = chosen == null)
            SecondaryButton("Deny", onClick = { actions.onDecide(taskId, false, null, false) }, loading = chosen == OwnerChoice.Deny, enabled = chosen == null)
            if (gated !in actions.askOnlyTools) {
                SecondaryButton(
                    "Always allow",
                    onClick = { actions.onDecide(taskId, true, gated, false) },
                    loading = chosen == OwnerChoice.AlwaysAllow,
                    enabled = chosen == null,
                )
                actions.onAllowEveryBot?.let { allow ->
                    SecondaryButton(
                        "Allow for every bot",
                        onClick = { allow(taskId, gated) },
                        loading = chosen == OwnerChoice.EveryBot,
                        enabled = chosen == null,
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VaultApprovalCard(call: ToolCall, actions: ChatActions) {
    val taskId = call.taskId ?: return
    val vault = call.vault ?: return
    val chosen = actions.settling[taskId]
    val text = remember(call, actions.botName) { vaultApprovalText(call, actions.botName, actions.now()) }
    CardFrame {
        Row(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalAlignment = Alignment.CenterVertically) {
            AppIcon(AppIcons.Key, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text("Vault", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        CardTitle(text.title)
        if (text.command != null) {
            Text(
                text.command,
                style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(Dims.fieldRadius))
                    .background(MaterialTheme.colorScheme.surfaceContainerHigh)
                    .horizontalScroll(rememberScrollState())
                    .padding(S.md),
            )
        }
        CardBody(text.description)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            PrimaryButton("Approve", onClick = { actions.onDecide(taskId, true, null, false) }, loading = chosen == OwnerChoice.Approve, enabled = chosen == null)
            SecondaryButton("Deny", onClick = { actions.onDecide(taskId, false, null, false) }, loading = chosen == OwnerChoice.Deny, enabled = chosen == null)
            if (vault.grantable) {
                SecondaryButton(
                    "For this chat",
                    onClick = { actions.onDecide(taskId, true, null, true) },
                    loading = chosen == OwnerChoice.ThisChat,
                    enabled = chosen == null,
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CredentialsCard(call: ToolCall, actions: ChatActions) {
    val taskId = call.taskId ?: return
    val chosen = actions.settling[taskId]
    val (title, description) = remember(call, actions.botName) { credentialRequestText(call, actions.botName, actions.now()) }
    CardFrame {
        CardTitle(title)
        CardBody(description)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            PrimaryButton("Sign in", onClick = { actions.onOpenCredentials(call) }, icon = AppIcons.Lock, loading = chosen == OwnerChoice.SignIn, enabled = chosen == null)
            SecondaryButton("Not now", onClick = { actions.onCancelCredentials(taskId) }, loading = chosen == OwnerChoice.NotNow, enabled = chosen == null)
        }
    }
}

@Composable
private fun TakeoverCard(call: ToolCall, actions: ChatActions) {
    val takeover = call.takeover ?: return
    CardFrame {
        CardTitle("${actions.botName} needs you on the computer")
        CardBody(takeover.reason)
        PrimaryButton("Open the computer", onClick = actions.onOpenComputer, icon = AppIcons.Monitor)
    }
}

@Composable
private fun CodeHandoffCard(call: ToolCall) {
    val code = call.code ?: return
    CardFrame {
        Row(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalAlignment = Alignment.CenterVertically) {
            AppIcon(AppIcons.Code, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text("T3 Code", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        CardTitle(code.title)
        if (code.repo != null) CardBody(code.repo)
    }
}

@Composable
private fun ArtifactToolCard(call: ToolCall, actions: ChatActions) {
    val artifact = call.artifact ?: return
    val botId = actions.toolImages?.botId
    CardFrame {
        Row(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalAlignment = Alignment.CenterVertically) {
            AppIcon(artifactIcon(artifact.kind), null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                "${artifact.kind} · v${artifact.seq} ${if (artifact.seq == 1) "created" else "updated"}",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        CardTitle(artifact.title)
        if (botId != null) {
            SecondaryButton("Open", onClick = { actions.onOpenLink(artifactLink(botId, artifact.id, artifact.seq)) }, icon = AppIcons.File)
        }
    }
}

@Composable
private fun QuestionCard(call: ToolCall, actions: ChatActions) {
    val taskId = call.taskId ?: return
    val questions = call.questions ?: return
    OwnerQuestionsCard(actions.botName, taskId, questions, actions.settling[taskId]) { actions.onAnswer(taskId, it) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun OwnerQuestionsCard(
    botName: String,
    taskId: Int,
    questions: List<OwnerQuestion>,
    settling: OwnerChoice?,
    onAnswer: (List<OwnerAnswer>?) -> Unit,
) {
    var selected by rememberSaveable(taskId) { mutableStateOf(questions.map { emptyList<String>() }) }
    var texts by rememberSaveable(taskId) { mutableStateOf(questions.map { "" }) }
    CardFrame {
        Text("$botName asks", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        questions.forEachIndexed { index, question ->
            QuestionBlock(
                question = question,
                selected = selected[index],
                onToggle = { label ->
                    val picks = selected[index]
                    val next = when {
                        label in picks -> picks - label
                        question.multiple -> picks + label
                        else -> listOf(label)
                    }
                    selected = selected.mapIndexed { at, old -> if (at == index) next else old }
                },
                text = texts[index],
                onText = { typed -> texts = texts.mapIndexed { at, old -> if (at == index) typed else old } },
                enabled = settling == null,
            )
        }
        val answered = selected.any { it.isNotEmpty() } || texts.any { it.isNotBlank() }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
            PrimaryButton(
                "Send answers",
                enabled = answered && settling == null,
                loading = settling == OwnerChoice.Answer,
                onClick = {
                    onAnswer(questions.indices.map { OwnerAnswer(selected[it], texts[it].trim().ifEmpty { null }) })
                },
            )
            SecondaryButton("Dismiss", onClick = { onAnswer(null) }, loading = settling == OwnerChoice.Dismiss, enabled = settling == null)
        }
    }
}

@Composable
internal fun UnknownWaitLine() {
    QuietLine("Something here waits for you. Update the app to answer it.")
}

@Composable
internal fun OwnerApprovalCard(
    botName: String,
    labels: ToolLabels,
    tool: String,
    preview: String,
    settling: OwnerChoice?,
    onDecide: (Boolean) -> Unit,
) {
    val facts = remember(preview) { previewFacts(preview) }
    CardFrame {
        CardTitle("$botName wants to ${toolAskLabel(labels, tool)}")
        for (fact in facts.orEmpty()) FactRow(fact)
        if (facts == null && preview.isNotBlank()) CardBody(preview)
        Row(horizontalArrangement = Arrangement.spacedBy(S.sm)) {
            PrimaryButton("Approve", onClick = { onDecide(true) }, loading = settling == OwnerChoice.Approve, enabled = settling == null)
            SecondaryButton("Deny", onClick = { onDecide(false) }, loading = settling == OwnerChoice.Deny, enabled = settling == null)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QuestionBlock(
    question: OwnerQuestion,
    selected: List<String>,
    onToggle: (String) -> Unit,
    text: String,
    onText: (String) -> Unit,
    enabled: Boolean,
) {
    Column(verticalArrangement = Arrangement.spacedBy(S.sm)) {
        CardTitle(question.question)
        if (question.description != null) CardBody(question.description)
        if (question.options.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
                for (option in question.options) {
                    Chip(option.label, onClick = { onToggle(option.label) }, selected = option.label in selected, enabled = enabled)
                }
            }
            if (question.multiple) CardBody("Pick any that apply.")
        }
        Field(
            value = text,
            onValueChange = onText,
            placeholder = if (question.options.isEmpty()) "Your answer" else "Or in your own words",
            singleLine = false,
            maxLines = 4,
            enabled = enabled,
        )
    }
}

@Composable
private fun AskedQuestions(call: ToolCall, note: String?) {
    val questions = call.questions ?: return
    CardFrame {
        questions.forEachIndexed { index, question ->
            Column {
                Text(question.question, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                val answer = call.answers?.getOrNull(index)
                val said = answer?.let { (it.selected + listOfNotNull(it.text)).filter { part -> part.isNotBlank() }.joinToString(", ") }.orEmpty()
                Text(
                    said.ifEmpty { if (call.answers != null) "Skipped" else note ?: "Not answered" },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

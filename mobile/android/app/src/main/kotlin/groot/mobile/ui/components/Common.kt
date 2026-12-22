package groot.mobile.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.AvatarStore
import groot.mobile.ui.brand.Accents
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.brand.Dims
import kotlinx.coroutines.delay

val LocalContainer = staticCompositionLocalOf<AppContainer> { error("No AppContainer provided") }

@Composable
fun AppIcon(
    icon: ImageVector,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    tint: Color = LocalContentColor.current,
    size: Dp = Dims.icon,
) {
    Icon(imageVector = icon, contentDescription = contentDescription, tint = tint, modifier = modifier.size(size))
}

@Composable
fun IconBtn(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    tint: Color = MaterialTheme.colorScheme.onSurface,
    background: Color = Color.Transparent,
    iconSize: Dp = Dims.icon,
    loading: Boolean = false,
) {
    val filled = background != Color.Transparent
    val off = !enabled && !loading
    val fill by animateColorAsState(if (filled && off) MaterialTheme.colorScheme.surfaceContainerHigh else background, label = "icon-button-fill")
    val ink = if (!off) tint else (if (filled) MaterialTheme.colorScheme.onSurfaceVariant else tint).copy(alpha = if (filled) 1f else DISABLED_ALPHA)
    val press = remember { MutableInteractionSource() }
    Box(
        modifier = modifier
            .size(Dims.iconButton)
            .pressScale(press)
            .clip(CircleShape)
            .background(fill)
            .clickable(press, LocalIndication.current, enabled = enabled && !loading, role = Role.Button, onClickLabel = label, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        if (loading) {
            CircularProgressIndicator(Modifier.size(iconSize), color = tint, strokeWidth = Dims.stroke)
        } else {
            AppIcon(icon, contentDescription = null, tint = ink, size = iconSize)
        }
    }
}

@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    icon: ImageVector? = null,
) {
    val haptics = LocalHapticFeedback.current
    PillButton(
        text = text,
        onClick = {
            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
            onClick()
        },
        modifier = modifier,
        enabled = enabled && !loading,
        loading = loading,
        icon = icon,
        container = MaterialTheme.colorScheme.primary,
        content = MaterialTheme.colorScheme.onPrimary,
    )
}

@Composable
fun SecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    icon: ImageVector? = null,
    destructive: Boolean = false,
) {
    PillButton(
        text = text,
        onClick = onClick,
        modifier = modifier,
        enabled = enabled && !loading,
        loading = loading,
        icon = icon,
        container = MaterialTheme.colorScheme.surfaceContainerHigh,
        content = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
    )
}

@Composable
private fun Modifier.pressScale(source: InteractionSource): Modifier {
    val pressed by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) PRESSED_SCALE else 1f, label = "press-scale")
    return graphicsLayer {
        scaleX = scale
        scaleY = scale
    }
}

private const val PRESSED_SCALE: Float = 0.96f

@Composable
private fun PillButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier,
    enabled: Boolean,
    loading: Boolean,
    icon: ImageVector?,
    container: Color,
    content: Color,
) {
    val off = !enabled && !loading
    val filled = container == MaterialTheme.colorScheme.primary
    val fill by animateColorAsState(if (off && filled) MaterialTheme.colorScheme.surfaceContainerHigh else container, label = "button-fill")
    val label = if (!off) content else (if (filled) MaterialTheme.colorScheme.onSurfaceVariant else content.copy(alpha = DISABLED_ALPHA))
    val press = remember { MutableInteractionSource() }
    Box(
        modifier = modifier
            .defaultMinSize(minHeight = Dims.iconButton)
            .pressScale(press)
            .clip(RoundedCornerShape(Dims.fieldRadius))
            .background(fill)
            .clickable(press, LocalIndication.current, enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = S.lg, vertical = S.sm),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier.alpha(if (loading) 0f else 1f),
            horizontalArrangement = Arrangement.spacedBy(S.sm, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (icon != null) AppIcon(icon, contentDescription = null, tint = label, size = Dims.iconSmall)
            Text(text, color = label, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Medium, maxLines = 1)
        }
        if (loading) CircularProgressIndicator(modifier = Modifier.size(Dims.iconSmall), color = content, strokeWidth = Dims.stroke)
    }
}

@Composable
fun Chip(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    icon: ImageVector? = null,
    enabled: Boolean = true,
) {
    val container by animateColorAsState(if (selected) MaterialTheme.colorScheme.surfaceContainerHigh else MaterialTheme.colorScheme.surfaceContainerHigh.copy(alpha = 0f), label = "chip-fill")
    val content = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(Dims.chipRadius))
            .background(container)
            .border(Dims.hairline, if (selected) MaterialTheme.colorScheme.surfaceContainerHigh else MaterialTheme.colorScheme.outline, RoundedCornerShape(Dims.chipRadius))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = S.md, vertical = S.xs)
            .alpha(if (enabled) 1f else DISABLED_ALPHA),
        horizontalArrangement = Arrangement.spacedBy(S.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) AppIcon(icon, contentDescription = null, tint = content, size = Dims.iconSmall)
        Text(
            text,
            color = content,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = if (selected) FontWeight.Medium else FontWeight.Normal,
            maxLines = 1,
        )
    }
}

@Composable
fun HairlineDivider(modifier: Modifier = Modifier) {
    HorizontalDivider(
        modifier = modifier,
        thickness = Dims.hairline,
        color = MaterialTheme.colorScheme.outlineVariant,
    )
}

@Composable
fun AppCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    padding: PaddingValues = PaddingValues(S.lg),
    content: @Composable ColumnScope.() -> Unit,
) {
    val shape = RoundedCornerShape(Dims.cardRadius)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(shape)
            .background(MaterialTheme.colorScheme.surfaceContainerLow)
            .border(Dims.hairline, MaterialTheme.colorScheme.outlineVariant, shape)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(padding),
        content = content,
    )
}

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelMedium,
        fontWeight = FontWeight.Medium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(vertical = S.xs),
    )
}

@Composable
fun StatusDot(color: Color, modifier: Modifier = Modifier) {
    Box(modifier.size(Dims.dot).clip(CircleShape).background(color))
}

val LocalAvatars = staticCompositionLocalOf<AvatarStore?> { null }

@Composable
fun BotAvatar(name: String, modifier: Modifier = Modifier, size: Dp = Dims.avatar) {
    val initial = name.trim().firstOrNull()?.uppercase() ?: "?"
    val tint = Accents.tileTint(name)
    Box(
        modifier = modifier
            .size(size)
            .clip(RoundedCornerShape(Dims.tileRadius))
            .background(tint.copy(alpha = TILE_BG_ALPHA)),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = initial,
            color = tint,
            style = when {
                size >= Dims.avatarLarge -> MaterialTheme.typography.titleLarge
                size <= Dims.avatarSmall -> MaterialTheme.typography.labelSmall
                else -> MaterialTheme.typography.labelMedium
            },
            fontWeight = FontWeight.SemiBold,
        )
    }
}

private const val LOADING_DELAY_MS: Long = 200

private const val TILE_BG_ALPHA: Float = 0.16f

@Composable
fun Avatar(name: String, modifier: Modifier = Modifier, size: Dp = Dims.avatar) {
    val initial = name.trim().firstOrNull()?.uppercase() ?: "?"
    Box(
        modifier = modifier.size(size).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceContainerHigh),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = initial,
            color = MaterialTheme.colorScheme.onSurface,
            style = if (size >= Dims.avatarLarge) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
fun ScreenScaffold(
    title: String,
    onBack: (() -> Unit)?,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    wrapActions: Boolean = false,
    actions: @Composable RowScope.() -> Unit = {},
    content: @Composable BoxScope.() -> Unit,
) {
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .then(if (wrapActions) Modifier.heightIn(min = Dims.topBarHeight) else Modifier.height(Dims.topBarHeight))
                .padding(horizontal = S.xs),
            verticalAlignment = if (wrapActions) Alignment.Top else Alignment.CenterVertically,
        ) {
            if (onBack != null) {
                Box(Modifier.height(Dims.topBarHeight), contentAlignment = Alignment.Center) { IconBtn(AppIcons.ArrowLeft, "Back", onBack) }
            } else {
                Spacer(Modifier.width(S.md))
            }
            if (wrapActions) {
                WrappingHeader(
                    title = {
                        HeaderTitle(
                            title,
                            subtitle,
                            maxLines = 2,
                            modifier = Modifier.heightIn(min = Dims.topBarHeight).padding(horizontal = S.xs),
                        )
                    },
                    actions = { Row(Modifier.height(Dims.topBarHeight), verticalAlignment = Alignment.CenterVertically, content = actions) },
                    modifier = Modifier.weight(1f),
                )
            } else {
                HeaderTitle(title, subtitle, maxLines = 1, modifier = Modifier.weight(1f).padding(horizontal = S.xs))
                actions()
            }
        }
        HairlineDivider()
        Box(Modifier.fillMaxSize(), content = content)
    }
}

@Composable
private fun WrappingHeader(title: @Composable () -> Unit, actions: @Composable () -> Unit, modifier: Modifier) {
    Layout(contents = listOf(title, actions), modifier = modifier) { (titles, buttons), constraints ->
        val width = constraints.maxWidth
        val placedButtons = buttons.map { it.measure(Constraints()) }
        val buttonsWidth = placedButtons.sumOf { it.width }
        val buttonsHeight = placedButtons.maxOfOrNull { it.height } ?: 0
        val beside = (width - buttonsWidth).coerceAtLeast(0)
        val fits = titles.sumOf { it.maxIntrinsicWidth(Constraints.Infinity) } <= beside
        val placedTitles = titles.map { it.measure(Constraints(maxWidth = if (fits) beside else width)) }
        val titleHeight = placedTitles.maxOfOrNull { it.height } ?: 0
        val height = if (fits) maxOf(titleHeight, buttonsHeight) else titleHeight + buttonsHeight
        layout(width, height) {
            placedTitles.forEach { it.placeRelative(0, if (fits) (height - it.height) / 2 else 0) }
            var x = width - buttonsWidth
            placedButtons.forEach {
                it.placeRelative(x, if (fits) (height - it.height) / 2 else titleHeight)
                x += it.width
            }
        }
    }
}

@Composable
private fun HeaderTitle(title: String, subtitle: String?, maxLines: Int, modifier: Modifier) {
    Column(modifier, verticalArrangement = Arrangement.Center) {
        Text(
            title,
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.Medium,
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
        )
        if (subtitle != null) {
            Text(
                subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun ScreenColumn(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = S.lg)
            .padding(top = S.lg, bottom = S.xl)
            .navigationBarsPadding(),
        verticalArrangement = Arrangement.spacedBy(S.md),
        content = content,
    )
}

@Composable
fun LoadingBox(modifier: Modifier = Modifier) {
    var slow by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        delay(LOADING_DELAY_MS)
        slow = true
    }
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        if (slow) CircularProgressIndicator(modifier = Modifier.size(Dims.iconLarge), color = MaterialTheme.colorScheme.onSurfaceVariant, strokeWidth = Dims.stroke)
    }
}

@Composable
fun EmptyState(
    title: String,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    body: String? = null,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    Column(
        modifier = modifier.fillMaxSize().padding(S.xxl),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(S.sm, Alignment.CenterVertically),
    ) {
        if (icon != null) AppIcon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = Dims.iconLarge)
        Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
        if (body != null) {
            Text(body, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        }
        if (actionLabel != null && onAction != null) {
            Spacer(Modifier.height(S.xs))
            PrimaryButton(actionLabel, onAction)
        }
    }
}

@Composable
fun Field(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String = "",
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = if (singleLine) 1 else 8,
    password: Boolean = false,
    enabled: Boolean = true,
    monospace: Boolean = false,
    supporting: String? = null,
    isError: Boolean = false,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    fill: ContentType? = null,
) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(S.xs)) {
        if (label != null) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        val style = (if (monospace) MaterialTheme.typography.bodyMedium.copy(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace) else MaterialTheme.typography.bodyLarge)
            .copy(color = MaterialTheme.colorScheme.onSurface)
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            enabled = enabled,
            singleLine = singleLine,
            minLines = minLines,
            maxLines = maxLines,
            textStyle = style,
            cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = keyboardOptions,
            keyboardActions = keyboardActions,
            modifier = Modifier.fillMaxWidth().then(if (fill != null) Modifier.semantics { contentType = fill } else Modifier),
            decorationBox = { inner ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .defaultMinSize(minHeight = S.touchTarget)
                        .clip(RoundedCornerShape(Dims.fieldRadius))
                        .background(MaterialTheme.colorScheme.surfaceContainer)
                        .border(
                            Dims.hairline,
                            if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.outlineVariant,
                            RoundedCornerShape(Dims.fieldRadius),
                        )
                        .padding(horizontal = S.lg, vertical = S.md),
                    contentAlignment = if (singleLine) Alignment.CenterStart else Alignment.TopStart,
                ) {
                    if (value.isEmpty() && placeholder.isNotEmpty()) {
                        Text(placeholder, style = style, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = maxLines)
                    }
                    inner()
                }
            },
        )
        if (supporting != null) {
            Text(
                supporting,
                style = MaterialTheme.typography.bodySmall,
                color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(
    onDismiss: () -> Unit,
    title: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = state,
        shape = RoundedCornerShape(topStart = Dims.cardRadius, topEnd = Dims.cardRadius),
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
        contentColor = MaterialTheme.colorScheme.onSurface,
    ) {
        LocalNotices.current?.let { NoticeHost(it) }
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = S.lg)
                .padding(bottom = S.xl),
            verticalArrangement = Arrangement.spacedBy(S.md),
        ) {
            if (title != null) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }
            content()
        }
    }
}

@Composable
fun ActionTile(icon: ImageVector, label: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Column(
        modifier
            .clip(RoundedCornerShape(Dims.fieldRadius))
            .clickable(role = Role.Button, onClick = onClick)
            .padding(vertical = S.sm, horizontal = S.xs),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(S.xs),
    ) {
        Box(
            Modifier.size(Dims.tile).clip(RoundedCornerShape(Dims.fieldRadius)).background(MaterialTheme.colorScheme.surfaceContainer),
            contentAlignment = Alignment.Center,
        ) {
            AppIcon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurface)
        }
        Text(label, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
    }
}

@Composable
fun MenuRow(
    icon: ImageVector,
    title: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    summary: String? = null,
    destructive: Boolean = false,
    enabled: Boolean = true,
    trailing: @Composable (() -> Unit)? = null,
) {
    val color = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Dims.fieldRadius))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .defaultMinSize(minHeight = S.touchTarget)
            .padding(horizontal = S.sm, vertical = S.sm),
        horizontalArrangement = Arrangement.spacedBy(S.lg),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AppIcon(icon, contentDescription = null, tint = color)
        Column(Modifier.weight(1f)) {
            Text(title, color = color, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (summary != null) {
                Text(summary, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        trailing?.invoke()
    }
}

@Composable
fun ConfirmDialog(
    title: String,
    text: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    destructive: Boolean = false,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Text(text) },
        confirmButton = {
            TextButton(onClick = onConfirm) {
                Text(confirmLabel, color = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } },
        containerColor = MaterialTheme.colorScheme.surfaceContainer,
    )
}

const val DISABLED_ALPHA: Float = 0.38f

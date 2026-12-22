package groot.mobile.ui.brand

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import groot.kit.theme.GrootTheme
import groot.kit.tokens.GrootColors
import groot.kit.tokens.GrootPalette

private val LightColors = GrootColors(
    primary = Color(0xFF141416),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFE6E6EA),
    onPrimaryContainer = Color(0xFF141416),
    secondary = Color(0xFF686870),
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFEBEBEF),
    onSecondaryContainer = Color(0xFF141416),
    background = Color(0xFFFFFFFF),
    onBackground = Color(0xFF141416),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF141416),
    surfaceVariant = Color(0xFFF3F3F5),
    onSurfaceVariant = Color(0xFF686870),
    surfaceContainerLow = Color(0xFFF7F7F8),
    surfaceContainer = Color(0xFFF2F2F4),
    surfaceContainerHigh = Color(0xFFE7E7EB),
    cardSurface = Color(0xFFF7F7F8),
    outline = Color(0xFFB4B4BC),
    outlineVariant = Color(0xFFE6E6EA),
    error = Color(0xFFDC2626),
    onError = Color(0xFFFFFFFF),
)

private val DarkColors = GrootColors(
    primary = Color(0xFFEDEDEF),
    onPrimary = Color(0xFF0B0B0D),
    primaryContainer = Color(0xFF28282E),
    onPrimaryContainer = Color(0xFFEDEDEF),
    secondary = Color(0xFF9A9AA3),
    onSecondary = Color(0xFF0B0B0D),
    secondaryContainer = Color(0xFF232328),
    onSecondaryContainer = Color(0xFFEDEDEF),
    background = Color(0xFF0B0B0D),
    onBackground = Color(0xFFEDEDEF),
    surface = Color(0xFF0B0B0D),
    onSurface = Color(0xFFEDEDEF),
    surfaceVariant = Color(0xFF16161A),
    onSurfaceVariant = Color(0xFF9A9AA3),
    surfaceContainerLow = Color(0xFF111114),
    surfaceContainer = Color(0xFF16161A),
    surfaceContainerHigh = Color(0xFF232328),
    cardSurface = Color(0xFF121215),
    outline = Color(0xFF4B4B55),
    outlineVariant = Color(0xFF26262B),
    error = Color(0xFFF87171),
    onError = Color(0xFF0B0B0D),
)

val BrandPalette: GrootPalette = GrootPalette(
    light = LightColors,
    dark = DarkColors,
)

object Accents {
    val success = Color(0xFF22C55E)
    val warning = Color(0xFFF59E0B)
    val info = Color(0xFF3B82F6)
    private val warningOnLight = Color(0xFFB45309)

    val warningText: Color
        @Composable @ReadOnlyComposable
        get() = if (GrootTheme.isDark) warning else warningOnLight

    private val tilePalette: List<Color> = listOf(
        Color(0xFF60A5FA),
        Color(0xFF34D399),
        Color(0xFFFBBF24),
        Color(0xFFF87171),
        Color(0xFFA78BFA),
        Color(0xFF2DD4BF),
        Color(0xFFFB923C),
        Color(0xFF818CF8),
    )

    fun tileTint(name: String): Color {
        val hash = name.trim().lowercase().fold(0) { acc, ch -> (acc * 31 + ch.code) and 0x7FFFFFFF }
        return tilePalette[hash % tilePalette.size]
    }
}

object Dims {
    val avatarSmall = 22.dp
    val avatarTopBar = 24.dp
    val avatar = 28.dp
    val avatarSheet = 36.dp
    val avatarLarge = 56.dp

    val iconSmall = 16.dp
    val icon = 18.dp
    val iconLarge = 22.dp
    val iconButton = 36.dp

    val tile = 44.dp
    val tileRadius = 6.dp
    val topBarHeight = 48.dp

    val bubbleRadius = 18.dp
    val bubbleMaxWidth = 320.dp
    val composerRadius = 18.dp
    val composerMinHeight = 48.dp
    val sendButton = 30.dp
    val thumbnail = 72.dp
    val imagePreviewMax = 240.dp

    val cardRadius = 12.dp
    val fieldRadius = 8.dp
    val chipRadius = 8.dp
    val dot = 6.dp
    val hairline = 1.dp
    val stroke = 1.5.dp

    val sheetRadius = 20.dp
    val shareCard = 104.dp
    val shareChipMaxWidth = 180.dp

    val drawerWidth = 296.dp
    val contentMaxWidth = 720.dp
    val sheetHandleWidth = 36.dp

    val pipMaxWidth = 240.dp
    val pipMaxStreamHeight = 160.dp
    val pipElevation = 8.dp

    val keyMinWidth = 44.dp
    val keyHeight = 38.dp

    val progress = 18.dp
    val logo = 40.dp
}

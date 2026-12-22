package groot.mobile.ui.brand

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.runtime.Composable
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.sp
import groot.kit.theme.GrootTheme
import groot.kit.theme.ThemeMode

private fun TextStyle.tight() = copy(letterSpacing = 0.sp)

private val BrandType = Typography().run {
    copy(
        titleLarge = titleLarge.copy(letterSpacing = (-0.2).sp),
        titleMedium = titleMedium.tight(),
        titleSmall = titleSmall.tight(),
        bodyLarge = bodyLarge.tight(),
        bodyMedium = bodyMedium.tight(),
        bodySmall = bodySmall.tight(),
        labelLarge = labelLarge.tight(),
        labelMedium = labelMedium.tight(),
        labelSmall = labelSmall.tight(),
    )
}

@Composable
fun BrandTheme(mode: ThemeMode, content: @Composable () -> Unit) {
    GrootTheme(mode = mode, palette = BrandPalette) {
        MaterialTheme(typography = BrandType, content = content)
    }
}

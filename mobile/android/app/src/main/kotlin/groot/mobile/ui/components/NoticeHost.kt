package groot.mobile.ui.components

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import groot.mobile.data.Notices
import kotlinx.coroutines.flow.collectLatest

val LocalNotices = staticCompositionLocalOf<Notices?> { null }

@Composable
fun NoticeHost(notices: Notices, modifier: Modifier = Modifier) {
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(notices) { notices.messages.collectLatest { snackbar.showSnackbar(it) } }
    SnackbarHost(snackbar, modifier) { data ->
        Snackbar(
            snackbarData = data,
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            contentColor = MaterialTheme.colorScheme.onSurface,
        )
    }
}

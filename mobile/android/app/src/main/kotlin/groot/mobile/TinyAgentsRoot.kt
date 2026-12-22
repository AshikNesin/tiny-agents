package groot.mobile

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import groot.mobile.feature.auth.AuthRoute
import groot.mobile.navigation.AppNavHost
import groot.mobile.ui.brand.Dims
import groot.mobile.ui.components.LocalNotices
import groot.mobile.ui.components.NoticeHost

@Composable
fun TinyAgentsRoot(container: AppContainer) {
    val session by container.session.state.collectAsStateWithLifecycle()
    CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.onBackground, LocalNotices provides container.notices) {
        Box(Modifier.fillMaxSize()) {
            if (session.signedIn) AppNavHost(container) else AuthRoute(container)
            NoticeHost(container.notices, Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = Dims.topBarHeight))
        }
    }
}

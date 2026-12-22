package groot.mobile.feature.settings

import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import groot.kit.buildinfo.BuildInfo
import groot.kit.settings.GrootSettingsScreen
import groot.kit.settings.SettingsAbout
import groot.kit.settings.SettingsActionRow
import groot.kit.settings.SettingsInfoRow
import groot.kit.settings.SettingsNavigationRow
import groot.kit.settings.SettingsSection
import groot.kit.theme.ThemeMode
import groot.mobile.R
import groot.mobile.data.Session
import groot.mobile.data.ViewerRole
import groot.mobile.push.PushStatus
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.components.ConfirmDialog
import groot.mobile.ui.makerUrl

@Composable
fun SettingsRoute(
    viewModel: SettingsViewModel,
    buildInfo: BuildInfo,
    onNavigateUp: () -> Unit,
    onOpenAbout: () -> Unit,
    onOpenPeople: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenSkills: () -> Unit = {},
    onOpenMemory: () -> Unit = {},
    onOpenConnections: () -> Unit = {},
    onOpenVault: () -> Unit = {},
) {
    val themeMode by viewModel.themeMode.collectAsStateWithLifecycle()
    val session by viewModel.session.collectAsStateWithLifecycle()
    val push by viewModel.push.collectAsStateWithLifecycle()
    val bots by viewModel.bots.collectAsStateWithLifecycle()
    val testNote by viewModel.testNote.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val signingOut by viewModel.signingOut.collectAsStateWithLifecycle()
    SettingsScreen(
        themeMode = themeMode,
        onThemeModeChange = viewModel::setThemeMode,
        session = session,
        guest = bots.role != ViewerRole.Owner,
        onSignOut = viewModel::signOut,
        onOpenPeople = onOpenPeople,
        onOpenNotifications = onOpenNotifications,
        onOpenSkills = onOpenSkills,
        onOpenMemory = onOpenMemory,
        onOpenConnections = onOpenConnections,
        onOpenVault = onOpenVault,
        onResetData = viewModel::resetAll,
        buildInfo = buildInfo,
        onNavigateUp = onNavigateUp,
        onOpenAbout = onOpenAbout,
        push = push,
        testNote = testNote,
        signingOut = signingOut,
        onSendTest = viewModel::sendTestNotification,
        onRetryPush = viewModel::retryPush,
        onOpenNotificationSettings = { openNotificationSettings(context) },
    )
}

@Composable
fun SettingsScreen(
    themeMode: ThemeMode,
    onThemeModeChange: (ThemeMode) -> Unit,
    session: Session,
    guest: Boolean,
    onSignOut: () -> Unit,
    onOpenPeople: () -> Unit,
    onResetData: () -> Unit,
    onOpenNotifications: () -> Unit = {},
    onOpenSkills: () -> Unit = {},
    onOpenMemory: () -> Unit = {},
    onOpenConnections: () -> Unit = {},
    onOpenVault: () -> Unit = {},
    buildInfo: BuildInfo,
    onNavigateUp: () -> Unit,
    onOpenAbout: () -> Unit,
    push: PushStatus = PushStatus(),
    testNote: String? = null,
    onSendTest: () -> Unit = {},
    onRetryPush: () -> Unit = {},
    onOpenNotificationSettings: () -> Unit = {},
    signingOut: Boolean = false,
) {
    var confirmSignOut by remember { mutableStateOf(false) }
    if (confirmSignOut) {
        ConfirmDialog(
            title = "Sign out?",
            text = "This phone stops getting notifications until you sign in again.",
            confirmLabel = "Sign out",
            destructive = true,
            onConfirm = {
                confirmSignOut = false
                onSignOut()
            },
            onDismiss = { confirmSignOut = false },
        )
    }
    GrootSettingsScreen(
        themeMode = themeMode,
        onThemeModeChange = onThemeModeChange,
        onNavigateUp = onNavigateUp,
        onOpenAbout = onOpenAbout,
        onResetData = onResetData,
        about = SettingsAbout(
            appName = stringResource(R.string.app_name),
            buildInfo = buildInfo,
            feedbackEmail = stringResource(R.string.config_feedback_email),
            makerName = stringResource(R.string.config_maker_name),
            makerUrl = makerUrl(),
        ),
    ) {
        SettingsSection(title = "Account") {
            SettingsInfoRow(
                title = session.user?.name ?: session.user?.email ?: "Signed out",
                summary = session.user?.takeIf { it.name != null }?.email,
                icon = rememberVectorPainter(AppIcons.User),
            )
            SettingsInfoRow(
                title = "Server",
                summary = session.serverUrl?.substringAfter("://"),
                icon = rememberVectorPainter(AppIcons.Server),
            )
            if (!guest) {
                SettingsNavigationRow(
                    title = "People",
                    summary = "Guests you share bots with",
                    icon = rememberVectorPainter(AppIcons.Users),
                    onClick = onOpenPeople,
                )
            }
            SettingsActionRow(
                title = if (signingOut) "Signing out\u2026" else "Sign out",
                icon = rememberVectorPainter(AppIcons.LogOut),
                onClick = { if (!signingOut) confirmSignOut = true },
            )
        }
        if (!guest) {
            SettingsSection(title = "Bots") {
                SettingsNavigationRow(
                    title = "Skills",
                    icon = rememberVectorPainter(AppIcons.Sparkle),
                    onClick = onOpenSkills,
                )
                SettingsNavigationRow(
                    title = "Memory",
                    icon = rememberVectorPainter(AppIcons.Layers),
                    onClick = onOpenMemory,
                )
                SettingsNavigationRow(
                    title = "Connections",
                    icon = rememberVectorPainter(AppIcons.Plug),
                    onClick = onOpenConnections,
                )
                SettingsNavigationRow(
                    title = "Vault",
                    icon = rememberVectorPainter(AppIcons.Key),
                    onClick = onOpenVault,
                )
            }
            SettingsSection(title = "Notifications") {
                SettingsNavigationRow(
                    title = "Where and what to send",
                    summary = "Phone, Pushover or off, events, quiet hours",
                    icon = rememberVectorPainter(AppIcons.Settings),
                    onClick = onOpenNotifications,
                )
                if (push.state != PushStatus.State.Unsupported) PushRows(push, testNote, onSendTest, onRetryPush, onOpenNotificationSettings)
            }
        }
    }
}

@Composable
private fun PushRows(
    push: PushStatus,
    testNote: String?,
    onSendTest: () -> Unit,
    onRetryPush: () -> Unit,
    onOpenNotificationSettings: () -> Unit,
) {
    SettingsInfoRow(
        title = pushTitle(push),
        summary = pushSummary(push),
        icon = rememberVectorPainter(AppIcons.Bell),
    )
    when (push.state) {
        PushStatus.State.On -> SettingsActionRow(
            title = "Send test notification",
            summary = testNote,
            icon = rememberVectorPainter(AppIcons.Zap),
            onClick = onSendTest,
        )
        PushStatus.State.PermissionOff -> SettingsActionRow(
            title = "Allow notifications",
            summary = "Opens Android settings for this app",
            icon = rememberVectorPainter(AppIcons.External),
            onClick = onOpenNotificationSettings,
        )
        PushStatus.State.Registering, PushStatus.State.Unknown -> Unit
        else -> SettingsActionRow(
            title = "Try again",
            icon = rememberVectorPainter(AppIcons.Refresh),
            onClick = onRetryPush,
        )
    }
}

private fun pushTitle(push: PushStatus): String = when (push.state) {
    PushStatus.State.On -> "On"
    PushStatus.State.Registering, PushStatus.State.Unknown -> "Setting up"
    PushStatus.State.PermissionOff -> "Off"
    PushStatus.State.NoGooglePlay -> "Needs Google Play services"
    PushStatus.State.ServerTooOld -> "Your server needs an update"
    PushStatus.State.Failed -> "Not working"
    PushStatus.State.Unsupported -> "Not offered"
}

private fun pushSummary(push: PushStatus): String? = when (push.state) {
    PushStatus.State.On -> "Through Google"
    PushStatus.State.Registering, PushStatus.State.Unknown -> null
    PushStatus.State.PermissionOff -> "Allow notifications for this app in Android settings"
    PushStatus.State.NoGooglePlay -> "Phone notifications come through Google Play services, which this phone doesn't have"
    PushStatus.State.ServerTooOld -> "It doesn't send phone notifications yet. Update it (Settings, Updates on the web), then try again."
    PushStatus.State.Failed -> push.detail
    PushStatus.State.Unsupported -> null
}

private fun openNotificationSettings(context: Context) {
    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
}

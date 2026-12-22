package groot.mobile.feature.manage

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.vault.VaultKinds
import groot.mobile.data.vault.VaultPolicyDraft
import groot.mobile.data.vault.isValidHandle
import groot.mobile.data.vault.suggestHandle
import groot.mobile.data.vault.vaultCreateBody
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.components.Chip
import groot.mobile.ui.components.Field
import groot.mobile.ui.components.LoadableContent
import groot.mobile.ui.components.PrimaryButton
import groot.mobile.ui.components.ScreenColumn
import groot.mobile.ui.components.ScreenScaffold
import groot.mobile.ui.components.rememberResource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VaultNewItemRoute(container: AppContainer, kind: String, onSaved: (String) -> Unit, onBack: () -> Unit) {
    val overview = rememberResource("vault") { container.api.vaultOverview() }
    val bots by container.bots.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf("") }
    var website by remember { mutableStateOf("") }
    val values = remember { mutableStateMapOf<String, String>() }
    val added = remember { mutableStateListOf<String>() }
    var policy by remember { mutableStateOf(VaultPolicyDraft.defaultFor(kind)) }
    var handleTouched by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }

    ScreenScaffold(title = "New ${VaultKinds.label(kind).lowercase()}", onBack = onBack) {
        LoadableContent(overview) { data ->
            ScreenColumn {
                Field(
                    value = title,
                    onValueChange = {
                        title = it
                        if (!handleTouched) policy = policy.copy(handle = suggestHandle(it))
                    },
                    label = "Name",
                    placeholder = if (kind == "card") "Amex personal" else "GitHub",
                )
                if (VaultKinds.usesWebsite(kind)) {
                    Field(
                        value = website,
                        onValueChange = { website = it },
                        label = "Website",
                        placeholder = if (kind == "card") "https://shop.example.com" else "https://github.com/login",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    )
                }
                for (field in VaultKinds.fields(kind).filter { !VaultKinds.isExtra(it) || it in added }) {
                    VaultValueInput(field, values[field].orEmpty(), { values[field] = it })
                }
                val extra = VaultKinds.fields(kind).filter { VaultKinds.isExtra(it) && it !in added }
                if (extra.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalArrangement = Arrangement.spacedBy(S.sm)) {
                        for (field in extra) Chip(VaultKinds.fieldLabel(field), onClick = { added.add(field) }, icon = AppIcons.Plus)
                    }
                }
                VaultPolicyForm(
                    kind = kind,
                    value = policy,
                    onChange = {
                        if (it.handle != policy.handle) handleTouched = true
                        policy = it
                    },
                    defaultTools = data.kindDefaults[kind].orEmpty(),
                    bots = bots.bots,
                    named = title.isNotBlank(),
                )
                PrimaryButton(
                    text = "Save",
                    modifier = Modifier.fillMaxWidth(),
                    loading = saving,
                    enabled = data.canCreate && title.isNotBlank() && isValidHandle(policy.handle),
                    onClick = {
                        saving = true
                        scope.launch {
                            try {
                                val item = container.api.createVaultItem(vaultCreateBody(kind, title, website, values.toMap(), policy))
                                container.notices.show("Saved")
                                overview.refresh()
                                onSaved(item.handle)
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                container.notices.showError(e, "Couldn't save the item.")
                            } finally {
                                saving = false
                            }
                        }
                    },
                )
                data.createBlockedWhy?.let {
                    Text("$it New items are off until it is ready.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }
}

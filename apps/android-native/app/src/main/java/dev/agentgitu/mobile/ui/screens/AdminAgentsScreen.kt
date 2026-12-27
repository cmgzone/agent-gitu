package dev.agentgitu.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.agentgitu.mobile.data.network.PikpamAdminAgentDeployment
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.AppUiState
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel

/**
 * Admin-only management for administrator-owned coding agents. Each instance is
 * provisioned with its own non-expiring admin API key (PIKPAM_ADMIN_API_KEY).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminAgentsScreen(
    state: AppUiState,
    vm: GituAppViewModel,
    onBack: () -> Unit,
) {
    val s = LocalStitchPalette.current
    var showCreate by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<PikpamAdminAgentDeployment?>(null) }
    var deleting by remember { mutableStateOf<PikpamAdminAgentDeployment?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            StitchCircleIconButton(
                icon = Icons.AutoMirrored.Filled.ArrowBack,
                contentDescription = "Back",
                onClick = onBack,
            )
            Column(modifier = Modifier.weight(1f)) {
                Text("Admin Agents", style = MaterialTheme.typography.titleLarge, color = s.onSurface)
                Text(
                    text = if (state.adminAgentsLoading) {
                        "Loading admin instances…"
                    } else {
                        "${state.adminAgents.size} admin instance${if (state.adminAgents.size == 1) "" else "s"} · own admin API key"
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = s.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            StitchCircleIconButton(
                icon = Icons.Default.Refresh,
                contentDescription = "Refresh admin agents",
                onClick = { vm.refreshAdminAgents() },
            )
            StitchCircleIconButton(
                icon = Icons.Default.Add,
                contentDescription = "Deploy admin agent",
                primary = true,
                onClick = { showCreate = true },
            )
        }

        HorizontalDivider(color = s.outlineVariant)

        val errorText = state.adminAgentsError ?: state.errorMessage
        if (!errorText.isNullOrBlank()) {
            Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                StitchBanner(text = errorText, isError = true)
            }
        }
        if (!state.bannerMessage.isNullOrBlank()) {
            Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                StitchBanner(text = state.bannerMessage, isError = false)
            }
        }

        PullToRefreshBox(
            isRefreshing = state.adminAgentsLoading,
            onRefresh = { vm.refreshAdminAgents() },
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item(key = "admin_note") {
                    StitchCard(modifier = Modifier.fillMaxWidth()) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Text(
                                text = "Administrator instances",
                                style = MaterialTheme.typography.titleSmall,
                                color = s.onSurface,
                            )
                            Text(
                                text = "Each admin agent runs with its own non-expiring admin API key (PIKPAM_ADMIN_API_KEY), uses Admin MCP, and is owned by your admin account. Apps deployed through it belong to the target customer VPS.",
                                style = MaterialTheme.typography.bodySmall,
                                color = s.onSurfaceVariant,
                            )
                        }
                    }
                }

                if (state.adminAgents.isEmpty() && !state.adminAgentsLoading) {
                    item(key = "empty") {
                        StitchCard(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    text = "No admin agents yet",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = s.onSurface,
                                )
                                Text(
                                    text = "Deploy an admin agent to create a persistent Admin MCP instance with its own admin API key.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = s.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }

                items(state.adminAgents, key = { it.id }) { dep ->
                    val busy = state.connectingInstanceId == dep.id
                    val active = dep.isActive
                    StitchCard(modifier = Modifier.fillMaxWidth()) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.Top,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    Text(
                                        text = dep.name.ifBlank { "Admin Agent" },
                                        style = MaterialTheme.typography.titleMedium,
                                        color = s.onSurface,
                                    )
                                    Text(
                                        text = dep.agentUrl ?: "Awaiting domain",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = s.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                StitchBadge(
                                    text = if (active) "Online" else dep.status,
                                    tone = if (active) BadgeTone.SUCCESS else BadgeTone.WARNING,
                                )
                            }

                            Text(
                                text = "${dep.ramLimitMb} MB RAM · ${dep.cpuLimit} vCPU · ${dep.storageLimitGb} GB · ${dep.maxApps} apps",
                                style = MaterialTheme.typography.bodySmall,
                                color = s.onSurfaceVariant,
                            )
                            Text(
                                text = "Own admin key: ${dep.agentApiKeyPrefix ?: "Provisioning…"} · no expiry",
                                style = MaterialTheme.typography.labelSmall,
                                color = s.primary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            if (!dep.adminEmail.isNullOrBlank()) {
                                Text(
                                    text = "Owner: ${dep.adminEmail}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = s.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }

                            StitchPrimaryButton(
                                text = when {
                                    busy -> "Opening admin agent…"
                                    active -> "Open Admin Agent"
                                    else -> "Waiting (${dep.status})"
                                },
                                onClick = { vm.connectToAdminAgent(dep) },
                                enabled = active && !state.connecting,
                                busy = busy,
                                modifier = Modifier.fillMaxWidth(),
                            )

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                StitchSecondaryButton(
                                    text = "Edit resources",
                                    onClick = { editing = dep },
                                    enabled = !state.adminAgentActionBusy,
                                    modifier = Modifier.weight(1f),
                                )
                                StitchSecondaryButton(
                                    text = "Remove",
                                    onClick = { deleting = dep },
                                    enabled = !state.adminAgentActionBusy,
                                    danger = true,
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCreate) {
        AdminAgentFormDialog(
            title = "Deploy admin agent",
            initial = null,
            busy = state.adminAgentActionBusy,
            onDismiss = { showCreate = false },
            onSubmit = { name, ram, cpu, storage, apps ->
                vm.deployAdminAgent(name, ram, cpu, storage, apps)
                showCreate = false
            },
        )
    }

    editing?.let { dep ->
        AdminAgentFormDialog(
            title = "Edit ${dep.name}",
            initial = dep,
            busy = state.adminAgentActionBusy,
            onDismiss = { editing = null },
            onSubmit = { _name, ram, cpu, storage, apps ->
                vm.updateAdminAgent(dep.id, ram, cpu, storage, apps)
                editing = null
            },
        )
    }

    deleting?.let { dep ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("Remove admin agent?") },
            text = { Text("Permanently remove \"${dep.name}\", its own admin API key, and its app slots?") },
            confirmButton = {
                TextButton(onClick = { vm.deleteAdminAgent(dep.id); deleting = null }) {
                    Text("Remove", color = s.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { deleting = null }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun AdminAgentFormDialog(
    title: String,
    initial: PikpamAdminAgentDeployment?,
    busy: Boolean,
    onDismiss: () -> Unit,
    onSubmit: (String, Int, Double, Int, Int) -> Unit,
) {
    val s = LocalStitchPalette.current
    var name by remember(initial?.id) { mutableStateOf(initial?.name.orEmpty()) }
    var ram by remember(initial?.id) { mutableStateOf((initial?.ramLimitMb ?: 4096).toString()) }
    var cpu by remember(initial?.id) {
        mutableStateOf(
            (initial?.cpuLimit ?: 2.0).let { if (it % 1.0 == 0.0) it.toInt().toString() else it.toString() },
        )
    }
    var storage by remember(initial?.id) { mutableStateOf((initial?.storageLimitGb ?: 40).toString()) }
    var apps by remember(initial?.id) { mutableStateOf((initial?.maxApps ?: 10).toString()) }

    val ramVal = ram.trim().toIntOrNull()
    val cpuVal = cpu.trim().toDoubleOrNull()
    val storageVal = storage.trim().toIntOrNull()
    val appsVal = apps.trim().toIntOrNull()
    val valid = ramVal != null && ramVal in 1024..16384 &&
        cpuVal != null && cpuVal >= 0.5 && cpuVal <= 8.0 &&
        storageVal != null && storageVal in 10..200 &&
        appsVal != null && appsVal in 1..20

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(title) },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (initial == null) {
                    StitchInputField(
                        value = name,
                        onValueChange = { name = it },
                        label = "Agent name (optional)",
                        placeholder = "Operations agent",
                    )
                }
                StitchInputField(
                    value = ram,
                    onValueChange = { ram = it.filter { ch -> ch.isDigit() } },
                    label = "RAM limit (MB, 1024–16384)",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                StitchInputField(
                    value = cpu,
                    onValueChange = { cpu = it },
                    label = "CPU limit (vCPU, 0.5–8)",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
                StitchInputField(
                    value = storage,
                    onValueChange = { storage = it.filter { ch -> ch.isDigit() } },
                    label = "Storage limit (GB, 10–200)",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                StitchInputField(
                    value = apps,
                    onValueChange = { apps = it.filter { ch -> ch.isDigit() } },
                    label = "Maximum apps (1–20)",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                if (!valid) {
                    Text(
                        text = "Use 1024–16384 MB RAM, 0.5–8 vCPU, 10–200 GB storage, and 1–20 apps.",
                        style = MaterialTheme.typography.labelSmall,
                        color = s.onSurfaceVariant,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = valid && !busy,
                onClick = { onSubmit(name.trim(), ramVal!!, cpuVal!!, storageVal!!, appsVal!!) },
            ) {
                Text(if (busy) "Saving…" else if (initial == null) "Deploy" else "Save")
            }
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onDismiss) { Text("Cancel") }
        },
    )
}

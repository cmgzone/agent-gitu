package dev.agentgitu.mobile.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.agentgitu.mobile.data.model.SkillItem
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.AppUiState
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel

@Composable
fun LocalPcLinkFullDialog(
    state: AppUiState,
    vm: GituAppViewModel,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    val clipboard = LocalClipboardManager.current
    val peers = state.localLinkStatus?.hub?.peers.orEmpty()
    val pairCode = state.localLinkPairCode
    var folderDraftByPeer by remember { mutableStateOf<Map<String, String>>(emptyMap()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Local PC Link", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 440.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = "Connect your Windows/macOS/Linux PC so Cloud agents can read/write shared folders, run commands, or view your local screen.",
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
                StitchPrimaryButton(
                    text = if (state.localLinkBusy) "Working…" else "Generate pairing code",
                    icon = Icons.Default.QrCode2,
                    enabled = !state.localLinkBusy,
                    onClick = { vm.generateLocalLinkPairCode() },
                    modifier = Modifier.fillMaxWidth(),
                )
                if (pairCode != null && pairCode.ok && pairCode.code.isNotBlank()) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = s.surfaceContainerLow,
                        border = BorderStroke(1.dp, s.primary),
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Pair code: ${pairCode.code}", style = MaterialTheme.typography.titleSmall.copy(fontFamily = FontFamily.Monospace), color = s.primary)
                            Text(pairCode.cloudUrl, style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            StitchSecondaryButton(
                                text = "Copy pairing bundle",
                                icon = Icons.Default.ContentCopy,
                                outlined = true,
                                onClick = {
                                    clipboard.setText(AnnotatedString(pairCode.bundle.ifBlank { pairCode.code }))
                                },
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    }
                }
                HorizontalDivider(color = s.outlineVariant)
                if (peers.isEmpty()) {
                    Text(
                        text = "No paired PCs yet. Generate a pairing code above and paste it in the desktop Agent Gitu Local PC Link panel.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                } else {
                    peers.forEach { peer ->
                        val folderInput = folderDraftByPeer[peer.id].orEmpty()
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = s.surfaceContainerLow,
                            border = BorderStroke(1.dp, s.outlineVariant),
                        ) {
                            Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(peer.deviceName.ifBlank { peer.id }, style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                                        Text(
                                            text = listOfNotNull(peer.platform, peer.hostname).joinToString(" · ").ifBlank { peer.id },
                                            style = MaterialTheme.typography.labelSmall,
                                            color = s.onSurfaceVariant,
                                        )
                                    }
                                    StitchBadge(
                                        text = if (peer.online) "Online" else "Offline",
                                        tone = if (peer.online) BadgeTone.SUCCESS else BadgeTone.NEUTRAL,
                                    )
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    StitchSecondaryButton(
                                        text = "Ping",
                                        enabled = !state.localLinkBusy && peer.online,
                                        outlined = true,
                                        onClick = { vm.testLocalLinkPeer(peer.id) },
                                        modifier = Modifier.weight(1f),
                                    )
                                    StitchSecondaryButton(
                                        text = "Revoke",
                                        enabled = !state.localLinkBusy,
                                        outlined = true,
                                        onClick = { vm.revokeLocalLinkPeer(peer.id) },
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                                LocalLinkSwitch("Allow file reads", peer.policy.allowReadFiles) {
                                    vm.updateLocalLinkPeerPolicy(peer.id, allowReadFiles = it)
                                }
                                LocalLinkSwitch("Allow file writes", peer.policy.allowWrites) {
                                    vm.updateLocalLinkPeerPolicy(peer.id, allowWrites = it)
                                }
                                LocalLinkSwitch("Allow commands", peer.policy.allowCommands) {
                                    vm.updateLocalLinkPeerPolicy(peer.id, allowCommands = it)
                                }
                                LocalLinkSwitch("Allow screen control", peer.policy.allowScreenControl) {
                                    vm.updateLocalLinkPeerPolicy(peer.id, allowScreenControl = it)
                                }
                                val folders = (peer.sharedFolders + peer.policy.allowedFolders).distinct()
                                if (folders.isNotEmpty()) {
                                    Text("Shared folders:", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                    folders.forEach { f ->
                                        Text(
                                            text = f,
                                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                                            color = s.onSurface,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.Bottom,
                                ) {
                                    Box(modifier = Modifier.weight(1f)) {
                                        StitchInputField(
                                            value = folderInput,
                                            onValueChange = { v -> folderDraftByPeer = folderDraftByPeer + (peer.id to v) },
                                            label = "Add shared folder",
                                            placeholder = "D:\\Projects\\app",
                                            mono = true,
                                        )
                                    }
                                    StitchSecondaryButton(
                                        text = "Add",
                                        enabled = folderInput.isNotBlank() && !state.localLinkBusy,
                                        onClick = {
                                            vm.updateLocalLinkPeerPolicy(peer.id, addFolder = folderInput)
                                            folderDraftByPeer = folderDraftByPeer - peer.id
                                        },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close", color = s.primary) } },
    )
}

@Composable
private fun LocalLinkSwitch(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    val s = LocalStitchPalette.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = s.onSurface)
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

@Composable
fun ChiefAuthorityFullDialog(
    state: AppUiState,
    vm: GituAppViewModel,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    var tab by remember { mutableStateOf("presets") } // "presets" | "rules" | "decisions"
    var ansPattern by remember { mutableStateOf("") }
    var ansValue by remember { mutableStateOf("") }
    var cmdPrefix by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Chief of Staff Authority", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 440.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf(
                        "presets" to "Preset",
                        "rules" to "Rules",
                        "decisions" to "Decisions (${state.chiefDecisions.size})",
                    ).forEach { (id, label) ->
                        Surface(
                            shape = CircleShape,
                            color = if (tab == id) s.primary else s.surfaceContainerLow,
                            modifier = Modifier.clickable { tab = id },
                        ) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelSmall,
                                color = if (tab == id) s.onPrimary else s.onSurface,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            )
                        }
                    }
                }
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    when (tab) {
                        "presets" -> {
                            if (state.chiefSettings.presets.isEmpty()) {
                                Text("Current policy: ${state.chiefSettings.settings.preset}", color = s.onSurfaceVariant)
                            } else {
                                state.chiefSettings.presets.forEach { preset ->
                                    val active = state.chiefSettings.settings.preset == preset.id
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(if (active) s.surfaceContainer else s.surfaceContainerLow)
                                            .clickable { vm.updateChiefPreset(preset.id) }
                                            .padding(12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(preset.label, style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                                            Text(preset.description, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                                        }
                                        if (active) StitchBadge(text = "Active", tone = BadgeTone.PRIMARY)
                                    }
                                }
                            }
                        }

                        "rules" -> {
                            Text("Standing answer rules", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                            state.chiefSettings.settings.answerRules.forEach { rule ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(s.surfaceContainerLow)
                                        .padding(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(rule.pattern, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                        Text("→ ${rule.answer}", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                                    }
                                    IconButton(onClick = { vm.deleteChiefAnswerRule(rule.id) }, modifier = Modifier.size(28.dp)) {
                                        Icon(Icons.Default.DeleteOutline, contentDescription = "Remove rule", tint = s.error, modifier = Modifier.size(16.dp))
                                    }
                                }
                            }
                            StitchInputField(value = ansPattern, onValueChange = { ansPattern = it }, label = "Question pattern")
                            StitchInputField(value = ansValue, onValueChange = { ansValue = it }, label = "Auto answer")
                            StitchSecondaryButton(
                                text = "Add answer rule",
                                outlined = true,
                                enabled = ansPattern.isNotBlank() && ansValue.isNotBlank(),
                                onClick = {
                                    vm.addChiefAnswerRule(ansPattern, ansValue)
                                    ansPattern = ""
                                    ansValue = ""
                                },
                                modifier = Modifier.fillMaxWidth(),
                            )

                            HorizontalDivider(color = s.outlineVariant)
                            Text("Standing command prefixes", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                            state.chiefSettings.settings.commandRules.forEach { rule ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(s.surfaceContainerLow)
                                        .padding(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        rule.prefix,
                                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                                        color = s.onSurface,
                                        modifier = Modifier.weight(1f),
                                    )
                                    IconButton(onClick = { vm.deleteChiefCommandRule(rule.id) }, modifier = Modifier.size(28.dp)) {
                                        Icon(Icons.Default.DeleteOutline, contentDescription = "Remove prefix", tint = s.error, modifier = Modifier.size(16.dp))
                                    }
                                }
                            }
                            StitchInputField(value = cmdPrefix, onValueChange = { cmdPrefix = it }, label = "Command prefix", placeholder = "npm run test", mono = true)
                            StitchSecondaryButton(
                                text = "Add command rule",
                                outlined = true,
                                enabled = cmdPrefix.isNotBlank(),
                                onClick = {
                                    vm.addChiefCommandRule(cmdPrefix)
                                    cmdPrefix = ""
                                },
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }

                        else -> {
                            if (state.chiefDecisions.isEmpty()) {
                                Text("No Chief of Staff decisions recorded yet.", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                            } else {
                                state.chiefDecisions.forEach { d ->
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = s.surfaceContainerLow,
                                        border = BorderStroke(1.dp, s.outlineVariant),
                                    ) {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(10.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                                Text(d.summary, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                                Text("${d.surface} · ${d.decision.action}", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                            }
                                            if (d.revokedAt != null) {
                                                StitchBadge(text = "Revoked", tone = BadgeTone.NEUTRAL)
                                            } else {
                                                TextButton(onClick = { vm.revokeChiefDecision(d.id) }) {
                                                    Text("Revoke", color = s.error)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close", color = s.primary) } },
    )
}

@Composable
fun DesktopWorkspaceParitySection(
    state: AppUiState,
    vm: GituAppViewModel,
) {
    val s = LocalStitchPalette.current
    val uriHandler = LocalUriHandler.current
    var showTeamProfileDialog by remember { mutableStateOf(false) }
    var showSkillsDialog by remember { mutableStateOf(false) }
    var showMcpDialog by remember { mutableStateOf(false) }

    // 1. Usage & Credits Card
    StitchCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Usage & PikRouter Credits", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                TextButton(onClick = { vm.openPikRouterTopup { url -> runCatching { uriHandler.openUri(url) } } }) {
                    Text("Top up", color = s.primary)
                }
            }
            val usage = state.usageSummary
            val bal = usage?.credits?.available ?: usage?.credits?.balance
            Text(
                text = if (bal != null) "${"%.2f".format(bal)} credits available" else "Sign in with PikRouter/Pikpam to load credit balance",
                style = MaterialTheme.typography.bodySmall,
                color = s.onSurface,
            )
            if (usage != null) {
                Text(
                    text = "Input: ${usage.tokens.inputTokens} · Output: ${usage.tokens.outputTokens} · Cached: ${usage.tokens.cachedTokens}",
                    style = MaterialTheme.typography.labelSmall,
                    color = s.onSurfaceVariant,
                )
                Text(
                    text = "${usage.tokens.sessions} coding runs · ${usage.tokens.coworkTurns} Cowork turns",
                    style = MaterialTheme.typography.labelSmall,
                    color = s.onSurfaceVariant,
                )
            }
        }
    }

    // 2. Cowork Learning & Pending Skills Card
    StitchCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Cowork Learning & Pending Skills", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                listOf(
                    "reactive" to "Each task",
                    "proactive" to "Proactive",
                    "off" to "Off",
                ).forEach { (mode, label) ->
                    val active = state.coworkLearning.mode == mode
                    Surface(
                        shape = CircleShape,
                        color = if (active) s.primary else s.surfaceContainerLow,
                        modifier = Modifier.clickable { vm.setCoworkLearningMode(mode) },
                    ) {
                        Text(
                            text = label,
                            style = MaterialTheme.typography.labelSmall,
                            color = if (active) s.onPrimary else s.onSurface,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        )
                    }
                }
            }
            if (state.pendingSkills.isNotEmpty()) {
                HorizontalDivider(color = s.outlineVariant)
                state.pendingSkills.forEach { sk ->
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = s.surfaceContainerLow,
                        border = BorderStroke(1.dp, s.outlineVariant),
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(sk.name, style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                            Text(sk.description.ifBlank { sk.source }, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                StitchPrimaryButton(text = "Approve", onClick = { vm.resolvePendingSkill(sk.id, true) }, modifier = Modifier.weight(1f))
                                StitchSecondaryButton(text = "Reject", outlined = true, onClick = { vm.resolvePendingSkill(sk.id, false) }, modifier = Modifier.weight(1f))
                            }
                        }
                    }
                }
            }
        }
    }

    // 3. Team Profile, Skills & MCP Quick Management Card
    StitchCard(modifier = Modifier.fillMaxWidth()) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { showTeamProfileDialog = true }
                    .padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Your Team Profile", style = MaterialTheme.typography.labelLarge, color = s.onSurface)
                    Text(
                        text = state.teamProfile.name.ifBlank { "Set your name & preferences for Cowork teammates" },
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Icon(Icons.Default.ChevronRight, contentDescription = null, tint = s.onSurfaceVariant)
            }
            HorizontalDivider(color = s.outlineVariant)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { showSkillsDialog = true }
                    .padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Workspace Skills", style = MaterialTheme.typography.labelLarge, color = s.onSurface)
                    Text("${state.skills.size} saved skills", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                }
                Icon(Icons.Default.ChevronRight, contentDescription = null, tint = s.onSurfaceVariant)
            }
            HorizontalDivider(color = s.outlineVariant)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { showMcpDialog = true }
                    .padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("MCP Tool Servers", style = MaterialTheme.typography.labelLarge, color = s.onSurface)
                    Text("${state.mcpServers.servers.size} configured servers", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                }
                Icon(Icons.Default.ChevronRight, contentDescription = null, tint = s.onSurfaceVariant)
            }
        }
    }

    if (showTeamProfileDialog) {
        var name by remember(state.teamProfile) { mutableStateOf(state.teamProfile.name) }
        var about by remember(state.teamProfile) { mutableStateOf(state.teamProfile.about) }
        var prefs by remember(state.teamProfile) { mutableStateOf(state.teamProfile.preferences) }
        AlertDialog(
            onDismissRequest = { showTeamProfileDialog = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Team Context Profile", color = s.onSurface) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    StitchInputField(value = name, onValueChange = { name = it }, label = "Your name")
                    StitchInputField(value = about, onValueChange = { about = it }, label = "Role / Context", singleLine = false, minLines = 2)
                    StitchInputField(value = prefs, onValueChange = { prefs = it }, label = "Preferences", singleLine = false, minLines = 2)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.saveTeamProfile(name, about, prefs)
                    showTeamProfileDialog = false
                }) { Text("Save", color = s.primary) }
            },
            dismissButton = { TextButton(onClick = { showTeamProfileDialog = false }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    if (showSkillsDialog) {
        var query by remember { mutableStateOf("") }
        var editingSkill by remember { mutableStateOf<SkillItem?>(null) }
        var creatingNew by remember { mutableStateOf(false) }
        var skName by remember { mutableStateOf("") }
        var skDesc by remember { mutableStateOf("") }
        var skInstr by remember { mutableStateOf("") }
        var skGlobal by remember { mutableStateOf(false) }

        AlertDialog(
            onDismissRequest = { showSkillsDialog = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Skills (${state.skills.size})", color = s.onSurface) },
            text = {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 420.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (creatingNew || editingSkill != null) {
                        if (editingSkill == null) {
                            StitchInputField(value = skName, onValueChange = { skName = it }, label = "Skill name", placeholder = "deploy-checklist")
                        } else {
                            Text("Editing skill: $skName", style = MaterialTheme.typography.labelLarge, color = s.primary)
                        }
                        StitchInputField(value = skDesc, onValueChange = { skDesc = it }, label = "Description")
                        StitchInputField(value = skInstr, onValueChange = { skInstr = it }, label = "Instructions", singleLine = false, minLines = 3)
                        if (editingSkill == null) {
                            LocalLinkSwitch("Global (all projects)", skGlobal) { skGlobal = it }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StitchSecondaryButton(
                                text = "Cancel",
                                outlined = true,
                                onClick = {
                                    creatingNew = false
                                    editingSkill = null
                                },
                                modifier = Modifier.weight(1f),
                            )
                            StitchPrimaryButton(
                                text = "Save skill",
                                enabled = skName.isNotBlank() && skInstr.isNotBlank(),
                                onClick = {
                                    vm.saveSkill(skName, skDesc, skInstr, skGlobal, editingSkill?.name)
                                    creatingNew = false
                                    editingSkill = null
                                },
                                modifier = Modifier.weight(1f),
                            )
                        }
                    } else {
                        StitchPrimaryButton(
                            text = "+ New skill",
                            onClick = {
                                skName = ""
                                skDesc = ""
                                skInstr = ""
                                skGlobal = false
                                creatingNew = true
                            },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        StitchInputField(value = query, onValueChange = { query = it }, label = "Search skills")
                        val filtered = state.skills.filter {
                            query.isBlank() || it.name.contains(query, ignoreCase = true) || it.description.contains(query, ignoreCase = true)
                        }
                        filtered.forEach { sk ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(s.surfaceContainerLow)
                                    .padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(sk.name, style = MaterialTheme.typography.labelLarge, color = s.onSurface)
                                    Text(sk.description.ifBlank { sk.scope }, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant, maxLines = 2)
                                }
                                IconButton(
                                    onClick = {
                                        editingSkill = sk
                                        skName = sk.name
                                        skDesc = sk.description
                                        skInstr = sk.instructions
                                    },
                                    modifier = Modifier.size(28.dp),
                                ) {
                                    Icon(Icons.Default.Edit, contentDescription = "Edit skill", tint = s.primary, modifier = Modifier.size(15.dp))
                                }
                                IconButton(onClick = { vm.deleteSkill(sk.name) }, modifier = Modifier.size(28.dp)) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete skill", tint = s.error, modifier = Modifier.size(15.dp))
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showSkillsDialog = false }) { Text("Close", color = s.onSurfaceVariant) } },
        )
    }

    if (showMcpDialog) {
        var mcName by remember { mutableStateOf("") }
        var mcCmd by remember { mutableStateOf("") }
        var mcArgs by remember { mutableStateOf("") }
        var mcGlobal by remember { mutableStateOf(true) }

        AlertDialog(
            onDismissRequest = { showMcpDialog = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("MCP Tool Servers", color = s.onSurface) },
            text = {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 420.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    state.mcpServers.servers.forEach { srv ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(s.surfaceContainerLow)
                                .padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(srv.name, style = MaterialTheme.typography.labelLarge, color = s.onSurface)
                                Text(
                                    text = "${srv.command} ${srv.args.joinToString(" ")}",
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                                    color = s.onSurfaceVariant,
                                    maxLines = 2,
                                )
                            }
                            IconButton(onClick = { vm.deleteMcpServer(srv.name) }, modifier = Modifier.size(28.dp)) {
                                Icon(Icons.Default.DeleteOutline, contentDescription = "Remove MCP server", tint = s.error, modifier = Modifier.size(15.dp))
                            }
                        }
                    }
                    HorizontalDivider(color = s.outlineVariant)
                    StitchInputField(value = mcName, onValueChange = { mcName = it }, label = "Server name", placeholder = "fs")
                    StitchInputField(value = mcCmd, onValueChange = { mcCmd = it }, label = "Command", placeholder = "npx", mono = true)
                    StitchInputField(value = mcArgs, onValueChange = { mcArgs = it }, label = "Args (space-separated)", mono = true)
                    LocalLinkSwitch("Global (all projects)", mcGlobal) { mcGlobal = it }
                    StitchPrimaryButton(
                        text = "Add MCP server",
                        enabled = mcName.isNotBlank() && mcCmd.isNotBlank(),
                        onClick = {
                            vm.addMcpServer(mcName, mcCmd, mcArgs.trim().split(Regex("\\s+")).filter { it.isNotBlank() }, mcGlobal)
                            mcName = ""
                            mcCmd = ""
                            mcArgs = ""
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    StitchSecondaryButton(
                        text = "+ Filesystem MCP (official)",
                        outlined = true,
                        onClick = {
                            val root = state.selectedProjectPath.ifBlank { "." }
                            vm.addMcpServer("fs", "npx", listOf("-y", "@modelcontextprotocol/server-filesystem", root), mcGlobal)
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = { TextButton(onClick = { showMcpDialog = false }) { Text("Close", color = s.onSurfaceVariant) } },
        )
    }
}

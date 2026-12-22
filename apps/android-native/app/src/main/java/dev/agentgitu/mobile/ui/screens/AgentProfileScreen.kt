package dev.agentgitu.mobile.ui.screens

import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.agentgitu.mobile.data.model.Teammate
import dev.agentgitu.mobile.data.model.TeammatePersonality
import dev.agentgitu.mobile.data.model.TeammateRole
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.AppUiState
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel

/**
 * Native Agent Profile Screen showing the teammate's official AI character or uploaded
 * avatar, capabilities, connected apps with real icons, model/compute configuration,
 * instructions, and quick actions (DM, Desktop, Voice, Connections, Edit, Delete).
 */
@Composable
fun AgentProfileScreen(
    teammate: Teammate,
    state: AppUiState,
    vm: GituAppViewModel,
    onBack: () -> Unit,
    onEdit: () -> Unit,
    onStartDm: () -> Unit,
) {
    val s = LocalStitchPalette.current
    val context = LocalContext.current
    val charSpec = remember(teammate) {
        resolveOfficialCharacter(teammate.avatar.shape, teammate.avatar.color, teammate.name)
    }
    var confirmDelete by remember { mutableStateOf(false) }
    var showModelPicker by remember { mutableStateOf(false) }
    var promptDraft by remember(teammate.id, teammate.systemPrompt) { mutableStateOf(teammate.systemPrompt) }
    var memoryQuery by remember(teammate.id) { mutableStateOf("") }
    var confirmClearMemory by remember { mutableStateOf(false) }
    var newRoleTitle by remember { mutableStateOf("") }
    var newRoleInstr by remember { mutableStateOf("") }

    LaunchedEffect(teammate.id) {
        vm.loadAgentMemory(teammate.id)
    }

    fun savePatch(
        allowShell: Boolean = teammate.allowShell,
        allowWrites: Boolean = teammate.allowWrites,
        allowConfig: Boolean = teammate.allowConfig,
        useHostComputer: Boolean = teammate.useHostComputer,
        allowComputerSwitch: Boolean = teammate.allowComputerSwitch,
        delegateOnly: Boolean = teammate.delegateOnly,
        cloudConnectionId: String = teammate.cloudConnectionId.orEmpty(),
        effort: String? = teammate.effort,
        skills: List<String> = teammate.skills,
        personality: TeammatePersonality? = teammate.personality,
        roles: List<TeammateRole> = teammate.roles,
        systemPrompt: String = teammate.systemPrompt,
    ) {
        vm.saveTeammate(
            id = teammate.id,
            name = teammate.name,
            tagline = teammate.tagline,
            systemPrompt = systemPrompt,
            color = resolveCharacterColorHex(teammate.avatar.shape, teammate.avatar.color, teammate.name),
            shape = teammate.avatar.shape,
            allowShell = allowShell,
            allowWrites = allowWrites,
            chiefOfStaff = teammate.chiefOfStaff,
            description = teammate.description,
            allowConfig = allowConfig,
            useHostComputer = useHostComputer,
            allowComputerSwitch = allowComputerSwitch,
            delegateOnly = delegateOnly,
            cloudConnectionId = cloudConnectionId,
            effort = effort,
            skills = skills,
            personality = personality,
            roles = roles,
            primaryRoleId = teammate.primaryRoleId,
        )
    }

    val avatarPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent(),
    ) { uri ->
        if (uri != null) {
            runCatching {
                val cr = context.contentResolver
                val rawMime = cr.getType(uri)?.lowercase().orEmpty()
                val mime = when {
                    rawMime.contains("png") -> "image/png"
                    rawMime.contains("webp") -> "image/webp"
                    else -> "image/jpeg"
                }
                val bytes = cr.openInputStream(uri)?.use { it.readBytes() } ?: return@runCatching
                if (bytes.size <= 4 * 1024 * 1024) {
                    val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    vm.uploadAgentAvatar(teammate.id, "data:$mime;base64,$b64")
                }
            }
        }
    }

    val agentAccounts = remember(state.connectedApps, state.connectionsAgentId, teammate.id) {
        if (state.connectionsAgentId == teammate.id) {
            (state.connectedApps.accounts + state.connectedApps.mail.accounts).distinctBy { it.id }
        } else {
            emptyList()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        // Top Header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                StitchCircleIconButton(
                    icon = Icons.AutoMirrored.Filled.ArrowBack,
                    contentDescription = "Back",
                    outlined = true,
                    size = 38.dp,
                    onClick = onBack,
                )
                Text("Agent Profile", style = MaterialTheme.typography.titleLarge, color = s.onSurface)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StitchCircleIconButton(
                    icon = Icons.Default.Edit,
                    contentDescription = "Edit teammate",
                    outlined = true,
                    size = 38.dp,
                    onClick = onEdit,
                )
                StitchCircleIconButton(
                    icon = Icons.Default.DeleteOutline,
                    contentDescription = "Remove teammate",
                    danger = true,
                    size = 38.dp,
                    onClick = { confirmDelete = true },
                )
            }
        }
        HorizontalDivider(color = s.outlineVariant)

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            // Hero Character Card
            StitchCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(18.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    StitchCharacterAvatar(
                        label = teammate.name,
                        accentHex = teammate.avatar.color,
                        shapeName = teammate.avatar.shape,
                        imageUrl = teammate.avatar.imageUrl,
                        size = 84.dp,
                        floating = true,
                        statusDotColor = s.success,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton(onClick = { avatarPicker.launch("image/*") }) {
                            Icon(Icons.Default.PhotoCamera, contentDescription = null, tint = s.primary, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(4.dp))
                            Text(
                                text = if (teammate.avatar.imageUrl.isNullOrBlank()) "Upload avatar" else "Change photo",
                                style = MaterialTheme.typography.labelMedium,
                                color = s.primary,
                            )
                        }
                        if (!teammate.avatar.imageUrl.isNullOrBlank()) {
                            TextButton(onClick = { vm.deleteAgentAvatar(teammate.id) }) {
                                Text("Use plush", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                            }
                        }
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(teammate.name, style = MaterialTheme.typography.headlineSmall, color = s.onSurface)
                        Text(
                            text = teammate.tagline.ifBlank { "AI Teammate" },
                            style = MaterialTheme.typography.bodySmall,
                            color = s.onSurfaceVariant,
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        StitchBadge(text = charSpec.displayName, tone = BadgeTone.NEUTRAL)
                        if (teammate.chiefOfStaff) {
                            StitchBadge(text = "Chief of Staff", tone = BadgeTone.PRIMARY)
                        }
                        StitchBadge(
                            text = if (teammate.useHostComputer) "Local Computer" else "Cloud",
                            tone = BadgeTone.SUCCESS,
                        )
                    }

                    // Quick Action Row
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        StitchPrimaryButton(
                            text = "Message",
                            icon = Icons.Default.ChatBubble,
                            onClick = onStartDm,
                            modifier = Modifier.weight(1f),
                        )
                        StitchSecondaryButton(
                            text = "Call",
                            icon = Icons.Default.Call,
                            outlined = true,
                            onClick = { vm.startCoworkVoiceCall(agentId = teammate.id) },
                            modifier = Modifier.weight(0.85f),
                        )
                        StitchSecondaryButton(
                            text = "Desktop",
                            icon = Icons.Default.DesktopWindows,
                            outlined = true,
                            onClick = { vm.openLiveDesktop(teammate.id, teammate.name) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }

            // Connected Apps Card
            StitchCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Connected Apps", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                        Text(
                            text = "Manage →",
                            style = MaterialTheme.typography.labelMedium,
                            color = s.primary,
                            modifier = Modifier.clickable { vm.openConnections(teammate.id) },
                        )
                    }
                    if (agentAccounts.isEmpty()) {
                        Text(
                            text = "No apps assigned to ${teammate.name} yet. Connect Gmail, GitHub, Slack, Calendar, or custom APIs.",
                            style = MaterialTheme.typography.bodySmall,
                            color = s.onSurfaceVariant,
                        )
                    } else {
                        agentAccounts.forEach { acc ->
                            val displayName = acc.label ?: acc.address ?: acc.toolkit.replaceFirstChar { it.uppercase() }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(s.surfaceContainerLow)
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                AppServiceLogo(
                                    serviceSlug = acc.toolkit.ifBlank { "mail" },
                                    fallbackLabel = displayName,
                                    servicesCatalog = state.connectedApps.services,
                                    size = 32.dp,
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = displayName,
                                        style = MaterialTheme.typography.labelMedium,
                                        color = s.onSurface,
                                    )
                                    Text(
                                        text = acc.toolkit.ifBlank { "mailbox" },
                                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                        color = s.onSurfaceVariant,
                                    )
                                }
                                StitchBadge(
                                    text = if (!acc.disabled && acc.status.equals("ACTIVE", ignoreCase = true)) "Connected" else acc.status.ifBlank { "Active" },
                                    tone = BadgeTone.SUCCESS,
                                )
                            }
                        }
                    }
                    StitchSecondaryButton(
                        text = "Connect apps & mailboxes",
                        icon = Icons.Default.Extension,
                        outlined = true,
                        onClick = { vm.openConnections(teammate.id) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            // Runtime & Permissions Card
            StitchCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Model & Permissions", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(s.surfaceContainerLow)
                            .clickable {
                                vm.refreshModels()
                                showModelPicker = true
                            }
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("AI Model", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                            Text(
                                text = teammate.model?.ifBlank { "Workspace default" } ?: "Workspace default",
                                style = MaterialTheme.typography.labelMedium,
                                color = s.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Text("Change →", style = MaterialTheme.typography.labelMedium, color = s.primary)
                    }

                    Text("Reasoning effort", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        listOf("low", "medium", "high", "max").forEach { ef ->
                            val sel = (teammate.effort ?: "high").equals(ef, ignoreCase = true)
                            Surface(
                                shape = CircleShape,
                                color = if (sel) s.primary else s.surfaceContainerLow,
                                modifier = Modifier.clickable { savePatch(effort = ef) },
                            ) {
                                Text(
                                    text = ef.replaceFirstChar { it.uppercase() },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (sel) s.onPrimary else s.onSurface,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                )
                            }
                        }
                    }

                    Text("Computer runtime", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        val hostSelected = teammate.useHostComputer
                        Surface(
                            shape = CircleShape,
                            color = if (hostSelected) s.primary else s.surfaceContainerLow,
                            modifier = Modifier.clickable { savePatch(useHostComputer = true, cloudConnectionId = "") },
                        ) {
                            Text(
                                text = "Host / Local",
                                style = MaterialTheme.typography.labelSmall,
                                color = if (hostSelected) s.onPrimary else s.onSurface,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            )
                        }
                        val privateSelected = !teammate.useHostComputer && teammate.cloudConnectionId.isNullOrBlank()
                        Surface(
                            shape = CircleShape,
                            color = if (privateSelected) s.primary else s.surfaceContainerLow,
                            modifier = Modifier.clickable { savePatch(useHostComputer = false, cloudConnectionId = "") },
                        ) {
                            Text(
                                text = "Private Linux",
                                style = MaterialTheme.typography.labelSmall,
                                color = if (privateSelected) s.onPrimary else s.onSurface,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            )
                        }
                        state.cloudServers.filter { it.hasCredential }.forEach { srv ->
                            val srvSelected = !teammate.useHostComputer && teammate.cloudConnectionId == srv.id
                            Surface(
                                shape = CircleShape,
                                color = if (srvSelected) s.primary else s.surfaceContainerLow,
                                modifier = Modifier.clickable { savePatch(useHostComputer = false, cloudConnectionId = srv.id) },
                            ) {
                                Text(
                                    text = srv.label.ifBlank { srv.host },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (srvSelected) s.onPrimary else s.onSurface,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                )
                            }
                        }
                    }

                    HorizontalDivider(color = s.outlineVariant)
                    ProfileToggleRow("Allow shell & terminal", teammate.allowShell) { savePatch(allowShell = it) }
                    ProfileToggleRow("Allow file writes", teammate.allowWrites) { savePatch(allowWrites = it) }
                    ProfileToggleRow("Allow self-config (tools/skills)", teammate.allowConfig) { savePatch(allowConfig = it) }
                    ProfileToggleRow("Allow computer switching", teammate.allowComputerSwitch) { savePatch(allowComputerSwitch = it) }
                    ProfileToggleRow("Delegate only (no direct tools)", teammate.delegateOnly) { savePatch(delegateOnly = it) }

                    val allSkills = remember(state.availableCoworkSkills, teammate.skills) {
                        (state.availableCoworkSkills + teammate.skills).map { it.trim() }.filter { it.isNotBlank() }.distinct()
                    }
                    if (allSkills.isNotEmpty()) {
                        HorizontalDivider(color = s.outlineVariant)
                        Text("Assigned skills", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                        @OptIn(ExperimentalLayoutApi::class)
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            allSkills.forEach { sk ->
                                val active = sk in teammate.skills
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = if (active) s.primary.copy(alpha = 0.14f) else s.surfaceContainerLow,
                                    border = BorderStroke(1.dp, if (active) s.primary else s.outlineVariant),
                                    modifier = Modifier.clickable {
                                        val nextSkills = if (active) teammate.skills - sk else teammate.skills + sk
                                        savePatch(skills = nextSkills)
                                    },
                                ) {
                                    Text(
                                        text = if (active) "✓ $sk" else sk,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (active) s.primary else s.onSurfaceVariant,
                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Personality & Roles Card
            StitchCard(modifier = Modifier.fillMaxWidth()) {
                val pers = teammate.personality ?: TeammatePersonality()
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Personality & Roles", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        listOf("warm", "direct", "playful", "executive").forEach { toneOpt ->
                            val sel = pers.tone.equals(toneOpt, ignoreCase = true)
                            Surface(
                                shape = CircleShape,
                                color = if (sel) s.primary else s.surfaceContainerLow,
                                modifier = Modifier.clickable { savePatch(personality = pers.copy(tone = toneOpt)) },
                            ) {
                                Text(
                                    text = "Tone: $toneOpt",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (sel) s.onPrimary else s.onSurface,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                )
                            }
                        }
                    }
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        listOf("reactive", "helpful", "proactive").forEach { pOpt ->
                            val sel = pers.proactivity.equals(pOpt, ignoreCase = true)
                            Surface(
                                shape = CircleShape,
                                color = if (sel) s.primary else s.surfaceContainerLow,
                                modifier = Modifier.clickable { savePatch(personality = pers.copy(proactivity = pOpt)) },
                            ) {
                                Text(
                                    text = "Initiative: $pOpt",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (sel) s.onPrimary else s.onSurface,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                )
                            }
                        }
                    }
                    if (teammate.roles.isNotEmpty()) {
                        teammate.roles.forEach { role ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(s.surfaceContainerLow)
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(role.title.ifBlank { role.name }, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                    if (role.instructions.isNotBlank()) {
                                        Text(role.instructions, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant, maxLines = 2)
                                    }
                                }
                                IconButton(
                                    onClick = { savePatch(roles = teammate.roles.filterNot { it == role }) },
                                    modifier = Modifier.size(28.dp),
                                ) {
                                    Icon(Icons.Default.Close, contentDescription = "Remove role", tint = s.error, modifier = Modifier.size(15.dp))
                                }
                            }
                        }
                    }
                    StitchInputField(
                        value = newRoleTitle,
                        onValueChange = { newRoleTitle = it },
                        label = "Add role title",
                        placeholder = "Release Manager",
                    )
                    StitchInputField(
                        value = newRoleInstr,
                        onValueChange = { newRoleInstr = it },
                        label = "Role focus (optional)",
                        placeholder = "Check changelog and release readiness…",
                    )
                    StitchSecondaryButton(
                        text = "Add role",
                        outlined = true,
                        enabled = newRoleTitle.isNotBlank(),
                        onClick = {
                            val added = TeammateRole(
                                id = "role-${System.currentTimeMillis()}",
                                name = newRoleTitle.trim(),
                                title = newRoleTitle.trim(),
                                instructions = newRoleInstr.trim(),
                            )
                            savePatch(roles = teammate.roles + added)
                            newRoleTitle = ""
                            newRoleInstr = ""
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            // System Instructions Card (editable + AI Refine)
            StitchCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("System Instructions", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                        TextButton(
                            enabled = promptDraft.isNotBlank() && !state.refiningPrompt,
                            onClick = { vm.refinePrompt(promptDraft, "instruction") { promptDraft = it } },
                        ) {
                            Icon(Icons.Default.AutoAwesome, contentDescription = null, tint = s.primary, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(4.dp))
                            Text(if (state.refiningPrompt) "Refining…" else "Refine", color = s.primary)
                        }
                    }
                    StitchInputField(
                        value = promptDraft,
                        onValueChange = { promptDraft = it },
                        label = "Instructions",
                        singleLine = false,
                        minLines = 3,
                    )
                    if (promptDraft != teammate.systemPrompt) {
                        StitchPrimaryButton(
                            text = "Save instructions",
                            enabled = promptDraft.isNotBlank(),
                            onClick = { savePatch(systemPrompt = promptDraft) },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }

            // Private Memory Card (search, inspect/correct, archive, clear all)
            StitchCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "Private Memory (${state.agentMemoryCounts[teammate.id] ?: state.selectedAgentMemories.size})",
                            style = MaterialTheme.typography.titleSmall,
                            color = s.onSurface,
                        )
                        if (state.selectedAgentMemories.isNotEmpty()) {
                            TextButton(onClick = { confirmClearMemory = true }) {
                                Text("Clear all", color = s.error)
                            }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.Bottom,
                    ) {
                        Box(modifier = Modifier.weight(1f)) {
                            StitchInputField(
                                value = memoryQuery,
                                onValueChange = {
                                    memoryQuery = it
                                    vm.loadAgentMemory(teammate.id, it)
                                },
                                label = "Search memories",
                                placeholder = "Filter private memories…",
                            )
                        }
                    }
                    if (state.agentMemoryLoading) {
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    }
                    if (state.selectedAgentMemories.isEmpty()) {
                        Text(
                            text = "No private memories stored yet.",
                            style = MaterialTheme.typography.bodySmall,
                            color = s.onSurfaceVariant,
                        )
                    } else {
                        state.selectedAgentMemories.take(25).forEach { mem ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(s.surfaceContainerLow)
                                    .clickable { vm.loadAgentMemoryDetail(teammate.id, mem.id) }
                                    .padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(mem.claim, style = MaterialTheme.typography.bodySmall, color = s.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    Text("${mem.type} · ${mem.updatedAt.take(10)}", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                }
                                Icon(Icons.Default.ChevronRight, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
            }
        }
    }

    val memDetail = state.selectedMemoryDetail
    if (memDetail != null) {
        var claimDraft by remember(memDetail.entry.id, memDetail.entry.updatedAt) { mutableStateOf(memDetail.entry.claim) }
        AlertDialog(
            onDismissRequest = { vm.clearSelectedMemoryDetail() },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Memory Detail", color = s.onSurface) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    StitchInputField(
                        value = claimDraft,
                        onValueChange = { claimDraft = it },
                        label = "Memory claim",
                        singleLine = false,
                        minLines = 2,
                    )
                    Text(
                        text = "${memDetail.entry.type} · ${memDetail.entry.status}",
                        style = MaterialTheme.typography.labelSmall,
                        color = s.onSurfaceVariant,
                    )
                    memDetail.entry.evidence?.takeIf { it.isNotBlank() }?.let { ev ->
                        Text(ev, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant, maxLines = 4)
                    }
                }
            },
            confirmButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    TextButton(onClick = { vm.archiveAgentMemory(teammate.id, memDetail.entry.id) }) {
                        Text("Archive", color = s.error)
                    }
                    TextButton(
                        enabled = claimDraft.isNotBlank(),
                        onClick = {
                            vm.updateAgentMemory(
                                agentId = teammate.id,
                                memoryId = memDetail.entry.id,
                                claim = claimDraft,
                                expectedUpdatedAt = memDetail.entry.updatedAt,
                            )
                        },
                    ) { Text("Save", color = s.primary) }
                }
            },
            dismissButton = { TextButton(onClick = { vm.clearSelectedMemoryDetail() }) { Text("Close", color = s.onSurfaceVariant) } },
        )
    }

    if (confirmClearMemory) {
        AlertDialog(
            onDismissRequest = { confirmClearMemory = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Clear ${teammate.name}'s memories?", color = s.onSurface) },
            text = { Text("This clears all private memories learned by ${teammate.name}.", color = s.onSurfaceVariant) },
            confirmButton = {
                TextButton(onClick = {
                    confirmClearMemory = false
                    vm.clearAgentMemory(teammate.id)
                }) { Text("Clear all", color = s.error) }
            },
            dismissButton = { TextButton(onClick = { confirmClearMemory = false }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Remove ${teammate.name}?", color = s.onSurface) },
            text = { Text("This deletes the teammate profile from your Cowork roster.", color = s.onSurfaceVariant) },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmDelete = false
                        vm.deleteTeammate(teammate.id)
                    },
                ) { Text("Remove", color = s.error) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    if (showModelPicker) {
        ModelPickerDialog(
            title = "Model for ${teammate.name}",
            catalog = state.modelsCatalog,
            currentProvider = teammate.provider,
            currentModel = teammate.model,
            allowWorkspaceDefault = true,
            onRefresh = { vm.refreshModels(forceRefresh = true) },
            onSelect = { provider, model -> vm.updateTeammateModel(teammate, provider, model) },
            onDismiss = { showModelPicker = false },
        )
    }
}

@Composable
private fun ProfileToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    val s = LocalStitchPalette.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = s.onSurface)
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}

@Composable
private fun ProfileKeyValue(label: String, value: String) {
    val s = LocalStitchPalette.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
        Text(
            text = value,
            style = MaterialTheme.typography.labelMedium,
            color = s.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

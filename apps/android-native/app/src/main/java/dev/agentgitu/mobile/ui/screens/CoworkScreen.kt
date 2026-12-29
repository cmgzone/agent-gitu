package dev.agentgitu.mobile.ui.screens

import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.ImageLoader
import coil.compose.SubcomposeAsyncImage
import coil.request.ImageRequest
import dev.agentgitu.mobile.data.model.*
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.AppUiState
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel
import dev.agentgitu.mobile.ui.viewmodel.MainTab

private data class CoworkTimelineEntry(
    val key: String,
    val ts: String,
    val entry: Any,
)

private enum class HubFilter {
    ALL,
    TEAMS,
    DMS,
    INBOX,
}

internal fun chiefOfStaffPresenceTeammates(teammates: List<Teammate>): List<Teammate> =
    teammates.filter { it.chiefOfStaff }

/**
 * Exact Stitch Cowork Hub (cowork_hub_redesigned/code.html),
 * AI Teammates Roster (ai_teammates_roster/code.html),
 * Cowork Group/DM Chat (cowork_group_chat/code.html),
 * and integrated Shared Inbox rooms.
 */
@Composable
fun CoworkScreen(
    state: AppUiState,
    vm: GituAppViewModel,
) {
    var showRoster by remember { mutableStateOf(false) }
    var editingTeammate by remember { mutableStateOf<Teammate?>(null) }
    var showCreateTeammate by remember { mutableStateOf(false) }
    var showNewChatDialog by remember { mutableStateOf(false) }
    var showNewInboxRoomDialog by remember { mutableStateOf(false) }
    var showInboxInviteDialog by remember { mutableStateOf(false) }
    var showInboxMembersSheet by remember { mutableStateOf(false) }
    var showInboxInvitesSheet by remember { mutableStateOf(false) }
    var showSearch by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf(HubFilter.ALL) }
    var showSpacesDialog by remember { mutableStateOf(false) }
    var showGlobalSearchDialog by remember { mutableStateOf(false) }
    var showTemplatesDialog by remember { mutableStateOf(false) }
    var deletingConversation by remember { mutableStateOf<TeamConversation?>(null) }

    val profileAgent = state.selectedProfileAgentId?.let { id -> state.teammates.firstOrNull { it.id == id } }
    val hubVisible = profileAgent == null &&
        state.selectedInboxRoomId == null &&
        state.selectedConversationId == null &&
        !showRoster
    DisposableEffect(hubVisible) {
        if (hubVisible) vm.startCoworkHubPolling()
        onDispose { vm.stopCoworkHubPolling() }
    }
    if (profileAgent != null) {
        AgentProfileScreen(
            teammate = profileAgent,
            state = state,
            vm = vm,
            onBack = { vm.closeAgentProfile() },
            onEdit = { editingTeammate = profileAgent },
            onStartDm = {
                vm.closeAgentProfile()
                val existing = state.conversations.firstOrNull { it.kind == "dm" && it.memberIds == listOf(profileAgent.id) }
                if (existing != null) vm.openConversation(existing.id)
                else vm.createConversation(listOf(profileAgent.id), profileAgent.name, null)
            },
        )
    } else if (state.selectedInboxRoomId != null) {
        InboxRoomDetailScreen(roomId = state.selectedInboxRoomId, state = state, vm = vm)
    } else if (state.selectedConversationId != null) {
        CoworkChatScreen(state = state, vm = vm)
    } else if (showRoster) {
        TeammatesRosterScreen(
            state = state,
            onBack = { showRoster = false },
            onNewTeammate = { showCreateTeammate = true },
            onOpenTemplates = { showTemplatesDialog = true },
            onEditTeammate = { editingTeammate = it },
            onOpenProfile = { vm.openAgentProfile(it.id) },
            onStartDm = { ag ->
                showRoster = false
                val existing = state.conversations.firstOrNull { it.kind == "dm" && it.memberIds == listOf(ag.id) }
                if (existing != null) vm.openConversation(existing.id)
                else vm.createConversation(listOf(ag.id), ag.name, null)
            },
            onVoiceCall = { ag -> vm.startCoworkVoiceCall(agentId = ag.id) },
        )
    } else {
        CoworkHubContent(
            state = state,
            vm = vm,
            filter = filter,
            onFilterChange = { filter = it },
            showSearch = showSearch,
            searchQuery = searchQuery,
            onToggleSearch = {
                showSearch = !showSearch
                if (!showSearch) searchQuery = ""
            },
            onSearchChange = { searchQuery = it },
            onOpenRoster = { showRoster = true },
            onNewChat = {
                if (filter == HubFilter.INBOX) showNewInboxRoomDialog = true
                else showNewChatDialog = true
            },
            onNewInboxRoom = { showNewInboxRoomDialog = true },
            onInviteInbox = { showInboxInviteDialog = true },
            onOpenInboxMembers = { showInboxMembersSheet = true },
            onOpenInboxInvites = { showInboxInvitesSheet = true },
            onOpenSpaces = { showSpacesDialog = true },
            onOpenGlobalSearch = { showGlobalSearchDialog = true },
            onDeleteConversation = { deletingConversation = it },
        )
    }

    if (showNewChatDialog) {
        CreateConversationDialog(
            teammates = state.teammates,
            existingConversations = state.conversations,
            onDismiss = { showNewChatDialog = false },
            onCreate = { memberIds, title, chiefId ->
                showNewChatDialog = false
                val resolvedTitle = GituAppViewModel.resolveNewSessionTitle(
                    memberIds = memberIds,
                    rawTitle = title,
                    teammates = state.teammates,
                    existingConversations = state.conversations,
                )
                vm.createConversation(memberIds, resolvedTitle, chiefId)
            },
        )
    }

    if (showNewInboxRoomDialog) {
        CreateInboxRoomDialog(
            state = state,
            vm = vm,
            onDismiss = { showNewInboxRoomDialog = false },
        )
    }

    if (showInboxInviteDialog) {
        CreateInboxInviteDialog(
            state = state,
            vm = vm,
            onDismiss = { showInboxInviteDialog = false },
        )
    }

    if (showInboxMembersSheet) {
        InboxMembersSheet(
            state = state,
            vm = vm,
            onInviteClick = {
                showInboxMembersSheet = false
                showInboxInviteDialog = true
            },
            onDismiss = { showInboxMembersSheet = false },
        )
    }

    if (showInboxInvitesSheet) {
        InboxInvitesSheet(
            state = state,
            vm = vm,
            onCreateClick = {
                showInboxInvitesSheet = false
                showInboxInviteDialog = true
            },
            onDismiss = { showInboxInvitesSheet = false },
        )
    }

    if (showCreateTeammate || editingTeammate != null) {
        SaveTeammateDialog(
            initial = editingTeammate,
            refiningPrompt = state.refiningPrompt,
            onRefinePrompt = { text, cb -> vm.refinePrompt(text, "instruction", cb) },
            onDismiss = {
                showCreateTeammate = false
                editingTeammate = null
            },
            onSave = { id, name, tagline, description, prompt, color, shape, allowShell, allowWrites, allowConfig, useHostComputer, allowComputerSwitch, delegateOnly, chief, pendingAvatarDataUrl, removeAvatar ->
                showCreateTeammate = false
                editingTeammate = null
                vm.saveTeammate(
                    id = id,
                    name = name,
                    tagline = tagline,
                    systemPrompt = prompt,
                    color = color,
                    shape = shape,
                    allowShell = allowShell,
                    allowWrites = allowWrites,
                    chiefOfStaff = chief,
                    pendingAvatarDataUrl = pendingAvatarDataUrl,
                    removeAvatar = removeAvatar,
                    description = description,
                    allowConfig = allowConfig,
                    useHostComputer = useHostComputer,
                    allowComputerSwitch = allowComputerSwitch,
                    delegateOnly = delegateOnly,
                )
            },
        )
    }

    if (showSpacesDialog) {
        CoworkSpacesDialog(state = state, vm = vm, onDismiss = { showSpacesDialog = false })
    }

    if (showGlobalSearchDialog) {
        CoworkSearchDialog(state = state, vm = vm, onDismiss = { showGlobalSearchDialog = false })
    }

    if (showTemplatesDialog) {
        CoworkTemplatesDialog(
            hasTeammates = state.teammates.isNotEmpty(),
            onCreateTemplate = { tpl ->
                vm.saveTeammate(
                    id = null,
                    name = tpl.name,
                    tagline = tpl.tagline,
                    systemPrompt = tpl.systemPrompt,
                    color = tpl.color,
                    shape = tpl.shape,
                    allowShell = tpl.allowShell,
                    allowWrites = tpl.allowWrites,
                    chiefOfStaff = tpl.chiefOfStaff,
                )
            },
            onDeleteAll = { vm.deleteAllTeammates() },
            onDismiss = { showTemplatesDialog = false },
        )
    }

    val targetDeleteConv = deletingConversation
    if (targetDeleteConv != null) {
        AlertDialog(
            onDismissRequest = { deletingConversation = null },
            containerColor = LocalStitchPalette.current.surfaceContainerLowest,
            title = { Text("Delete conversation?", color = LocalStitchPalette.current.onSurface) },
            text = {
                Text(
                    text = "Remove \"${targetDeleteConv.title.ifBlank { "Conversation" }}\" and its history?",
                    color = LocalStitchPalette.current.onSurfaceVariant,
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.deleteConversation(targetDeleteConv.id)
                    deletingConversation = null
                }) { Text("Delete", color = LocalStitchPalette.current.error) }
            },
            dismissButton = {
                TextButton(onClick = { deletingConversation = null }) {
                    Text("Cancel", color = LocalStitchPalette.current.onSurfaceVariant)
                }
            },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CoworkHubContent(
    state: AppUiState,
    vm: GituAppViewModel,
    filter: HubFilter,
    onFilterChange: (HubFilter) -> Unit,
    showSearch: Boolean,
    searchQuery: String,
    onToggleSearch: () -> Unit,
    onSearchChange: (String) -> Unit,
    onOpenRoster: () -> Unit,
    onNewChat: () -> Unit,
    onNewInboxRoom: () -> Unit,
    onInviteInbox: () -> Unit,
    onOpenInboxMembers: () -> Unit,
    onOpenInboxInvites: () -> Unit,
    onOpenSpaces: () -> Unit,
    onOpenGlobalSearch: () -> Unit,
    onDeleteConversation: (TeamConversation) -> Unit,
) {
    val s = LocalStitchPalette.current
    val hostLabel = remember(state.serverUrl, state.connectedAgentName) {
        if (state.connectedAgentName.isNotBlank()) {
            "Cloud • ${state.connectedAgentName}"
        } else {
            val host = state.serverUrl.removePrefix("https://").removePrefix("http://")
            "Server • $host"
        }
    }
    val pendingRunWithApproval = state.runs.firstOrNull { it.pendingApprovals.isNotEmpty() }
    val pendingApproval = pendingRunWithApproval?.pendingApprovals?.firstOrNull()

    val q = searchQuery.trim().lowercase()
    val filteredConvs = state.conversations.filter { conv ->
        val matchesTab = when (filter) {
            HubFilter.ALL -> true
            HubFilter.TEAMS -> conv.kind == "group"
            HubFilter.DMS -> conv.kind != "group"
            HubFilter.INBOX -> false
        }
        val matchesQuery = q.isEmpty() || conv.title.lowercase().contains(q)
        matchesTab && matchesQuery
    }
    val filteredInboxRooms = if (filter == HubFilter.ALL || filter == HubFilter.INBOX) {
        state.inboxState?.rooms.orEmpty().filter { q.isEmpty() || it.title.lowercase().contains(q) }
    } else {
        emptyList()
    }
    val workingAgents = remember(state.teammates, state.busyAgentIds, state.waitingAgentIds) {
        state.teammates.filter { it.id in state.busyAgentIds || it.id in state.waitingAgentIds }
    }
    val presenceChiefs = remember(state.teammates) {
        chiefOfStaffPresenceTeammates(state.teammates)
    }
    val presenceAgents = remember(workingAgents, presenceChiefs) {
        (workingAgents + presenceChiefs).distinctBy { it.id }
    }
    val openAgentDm: (Teammate) -> Unit = { ag ->
        val dm = state.conversations.firstOrNull {
            it.kind == "dm" && it.memberIds == listOf(ag.id)
        }
        if (dm != null) vm.openConversation(dm.id)
        else vm.createConversation(listOf(ag.id), ag.name, null)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface)
            .statusBarsPadding(),
    ) {
        // Clean Messenger-Native Top Header (cowork_hub_redesigned/code.html)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clickable { vm.selectTab(MainTab.SETTINGS) },
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("Cowork", style = MaterialTheme.typography.headlineMedium, color = s.onSurface)
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLow,
                        border = androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                        modifier = Modifier.clickable { onOpenSpaces() },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Default.Layers, contentDescription = "Spaces", tint = s.primary, modifier = Modifier.size(12.dp))
                            Text(
                                text = state.activeSpace?.name ?: "Personal",
                                style = MaterialTheme.typography.labelSmall,
                                color = s.onSurface,
                                maxLines = 1,
                            )
                        }
                    }
                }
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(if (state.offlineMode) s.error else s.success),
                    )
                    Text(
                        text = hostLabel,
                        style = MaterialTheme.typography.labelSmall,
                        color = s.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Icon(Icons.Default.ExpandMore, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(14.dp))
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StitchCircleIconButton(
                    icon = if (showSearch) Icons.Default.Close else Icons.Default.Search,
                    contentDescription = "Search",
                    onClick = onToggleSearch,
                )
                StitchCircleIconButton(
                    icon = Icons.Default.EditNote,
                    contentDescription = "New session",
                    primary = true,
                    onClick = onNewChat,
                )
            }
        }

        if (showSearch) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                Box(modifier = Modifier.weight(1f)) {
                    StitchInputField(
                        value = searchQuery,
                        onValueChange = onSearchChange,
                        label = "Filter threads",
                        placeholder = "Search chats or inbox rooms…",
                    )
                }
                StitchSecondaryButton(
                    text = "Deep search",
                    outlined = true,
                    onClick = onOpenGlobalSearch,
                )
            }
        }

        if (state.offlineMode) {
            StitchBanner(
                text = "Offline — showing cached Cowork state. Reconnecting…",
                isError = true,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
            )
        }

        PullToRefreshBox(
            isRefreshing = state.isRefreshing,
            onRefresh = { vm.pullRefreshCoworkHub() },
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                // Working Agents Card (live presence from /api/cowork/agents)
                if (workingAgents.isNotEmpty()) {
                    item(key = "working_now") {
                        StitchCard(modifier = Modifier.fillMaxWidth().animateItem()) {
                            Column(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(8.dp)
                                            .clip(CircleShape)
                                            .background(s.success),
                                    )
                                    Text(
                                        text = "Working now",
                                        style = MaterialTheme.typography.titleSmall,
                                        color = s.onSurface,
                                        modifier = Modifier.weight(1f),
                                    )
                                    StitchBadge(
                                        text = "${workingAgents.size} active",
                                        tone = BadgeTone.SUCCESS,
                                        showDot = true,
                                    )
                                }
                                workingAgents.forEach { ag ->
                                    val isWaiting = ag.id in state.waitingAgentIds
                                    val activity = state.agentActivities[ag.id]?.label
                                        ?: if (isWaiting) "Waiting for your answers…" else "Working…"
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(14.dp))
                                            .stitchPressBounce(pressedScale = 0.97f) { openAgentDm(ag) }
                                            .padding(vertical = 2.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    ) {
                                        StitchCharacterAvatar(
                                            label = ag.name,
                                            accentHex = ag.avatar.color,
                                            shapeName = ag.avatar.shape,
                                            imageUrl = ag.avatar.imageUrl,
                                            size = 40.dp,
                                            floating = true,
                                            working = !isWaiting,
                                            statusDotColor = if (isWaiting) s.warning else s.success,
                                        )
                                        Column(
                                            modifier = Modifier.weight(1f),
                                            verticalArrangement = Arrangement.spacedBy(2.dp),
                                        ) {
                                            Text(
                                                text = ag.name,
                                                style = MaterialTheme.typography.labelLarge,
                                                color = s.onSurface,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                            Text(
                                                text = activity,
                                                style = MaterialTheme.typography.bodySmall,
                                                color = if (isWaiting) s.warning else s.onSurfaceVariant,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                        }
                                        StitchBadge(
                                            text = if (isWaiting) "Needs you" else "Working",
                                            tone = if (isWaiting) BadgeTone.WARNING else BadgeTone.SUCCESS,
                                            showDot = !isWaiting,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                // Chief of Staff & Working Agents Presence Strip
                item(key = "presence_strip") {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                        verticalAlignment = Alignment.Top,
                    ) {
                        presenceAgents.forEach { ag ->
                            val isBusy = ag.id in state.busyAgentIds
                            val isWaiting = ag.id in state.waitingAgentIds
                            val isActive = isBusy || isWaiting
                            val activityLabel = state.agentActivities[ag.id]?.label
                                ?: if (isWaiting) "Needs you" else "Working…"
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(5.dp),
                                modifier = Modifier
                                    .width(64.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .stitchPressBounce(pressedScale = 0.93f) { openAgentDm(ag) },
                            ) {
                                StitchCharacterAvatar(
                                    label = ag.name,
                                    accentHex = ag.avatar.color,
                                    shapeName = ag.avatar.shape,
                                    imageUrl = ag.avatar.imageUrl,
                                    size = 58.dp,
                                    floating = true,
                                    working = isBusy,
                                    statusDotColor = if (isWaiting) s.warning else s.success,
                                )
                                Text(
                                    text = ag.name,
                                    style = MaterialTheme.typography.labelMedium,
                                    color = s.onSurface,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (isActive) {
                                    Text(
                                        text = if (isWaiting) "Needs you" else activityLabel,
                                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.5.sp),
                                        color = if (isWaiting) s.warning else s.primary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                            }
                        }

                        // Dashed "+ Hire" Roster Button
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(5.dp),
                            modifier = Modifier
                                .width(64.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .stitchPressBounce(pressedScale = 0.93f, onClick = onOpenRoster),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(56.dp)
                                    .clip(CircleShape)
                                    .background(s.surfaceContainerLow)
                                    .border(1.dp, s.outline, CircleShape),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Default.PersonAdd, contentDescription = "Hire teammate", tint = s.onSurfaceVariant, modifier = Modifier.size(22.dp))
                            }
                            Text("Hire", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                        }
                    }
                }

                // Compact Inline Escalation Strip (appears when any coding gate needs approval)
                if (pendingApproval != null && pendingRunWithApproval != null) {
                    item(key = "escalation_strip") {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .animateItem()
                                .clip(RoundedCornerShape(20.dp))
                                .background(s.tertiaryContainer)
                                .padding(horizontal = 16.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            val escalationPres = remember(pendingApproval) {
                                cardActionPresentation(pendingApproval.tool, pendingApproval.why, pendingApproval.summary)
                            }
                            Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = s.onTertiaryContainer, modifier = Modifier.size(20.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = escalationPres.title,
                                    style = MaterialTheme.typography.labelLarge,
                                    color = s.onTertiaryContainer,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = escalationPres.detail.ifBlank { pendingRunWithApproval.goal },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = s.onTertiaryContainer.copy(alpha = 0.85f),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(s.tertiary)
                                    .stitchPressBounce(pressedScale = 0.92f) { vm.resolveApproval(pendingApproval.id, true) }
                                    .padding(horizontal = 12.dp, vertical = 6.dp),
                            ) {
                                Text("Approve", style = MaterialTheme.typography.labelMedium, color = s.onTertiary)
                            }
                        }
                    }
                }

                // Conversations Filter Tabs (All | Teams | DMs | Inbox)
                item(key = "filter_tabs") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            listOf(
                                HubFilter.ALL to "All",
                                HubFilter.TEAMS to "Teams",
                                HubFilter.DMS to "DMs",
                                HubFilter.INBOX to "Inbox",
                            ).forEach { (tab, label) ->
                                val active = filter == tab
                                Box(
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(if (active) s.primary else Color.Transparent)
                                        .stitchPressBounce(pressedScale = 0.93f) { onFilterChange(tab) }
                                        .padding(horizontal = 14.dp, vertical = 6.dp),
                                ) {
                                    Text(
                                        text = label,
                                        style = MaterialTheme.typography.labelMedium,
                                        color = if (active) s.onPrimary else s.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                        HorizontalDivider(color = s.outlineVariant)
                    }
                }

                // Owner Inbox Hub Controls (New Room · Invite Human · Members · Invites)
                if (filter == HubFilter.INBOX && state.inboxState?.role != "member") {
                    item(key = "inbox_actions") {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            InboxChipPill(
                                label = "New Room",
                                selected = true,
                                icon = Icons.Default.Add,
                                onClick = onNewInboxRoom,
                            )
                            InboxChipPill(
                                label = "Invite Human",
                                selected = false,
                                icon = Icons.Default.PersonAdd,
                                onClick = onInviteInbox,
                            )
                            InboxChipPill(
                                label = "Members (${state.inboxState?.members?.size ?: 0})",
                                selected = false,
                                icon = Icons.Default.Shield,
                                onClick = onOpenInboxMembers,
                            )
                            InboxChipPill(
                                label = "Invites (${state.inboxState?.invites?.size ?: 0})",
                                selected = false,
                                icon = Icons.Default.Link,
                                onClick = onOpenInboxInvites,
                            )
                        }
                    }
                }

                // Separated Thread Cards
                if (filteredConvs.isEmpty() && filteredInboxRooms.isEmpty()) {
                    item(key = "empty_hub") {
                        StitchCard(modifier = Modifier.fillMaxWidth().animateItem()) {
                            Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    text = if (filter == HubFilter.INBOX) "No Inbox rooms yet" else "No conversations here yet",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = s.onSurface,
                                )
                                Text(
                                    text = if (filter == HubFilter.INBOX) {
                                        "Create a shared Inbox room to collaborate with clients and AI teammates, take private notes, and delegate coding tasks."
                                    } else {
                                        "Tap the compose button above or a Chief of Staff avatar to start a Cowork thread."
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = s.onSurfaceVariant,
                                )
                                if (filter == HubFilter.INBOX && state.inboxState?.role != "member") {
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        StitchPrimaryButton(text = "New Room", icon = Icons.Default.Add, onClick = onNewInboxRoom)
                                        StitchSecondaryButton(text = "Invite", icon = Icons.Default.PersonAdd, onClick = onInviteInbox)
                                    }
                                }
                            }
                        }
                    }
                } else {
                    items(filteredConvs, key = { "conv_${it.id}" }) { conv ->
                        val convAgents = conv.memberIds.mapNotNull { id -> state.teammates.firstOrNull { it.id == id } }
                        val firstAgent = convAgents.firstOrNull()
                        val memberNames = convAgents.map { it.name }
                        val busyMember = conv.memberIds.firstOrNull { it in state.busyAgentIds }
                        val waitingMember = conv.memberIds.firstOrNull { it in state.waitingAgentIds }
                        val activeMember = busyMember ?: waitingMember
                        val isWaitingConv = busyMember == null && waitingMember != null
                        val activeLabel = activeMember?.let { state.agentActivities[it]?.label }
                            ?: if (isWaitingConv) "Waiting for your answers…" else "Working…"
                        StitchCard(
                            modifier = Modifier
                                .fillMaxWidth()
                                .animateItem(),
                            onClick = { vm.openConversation(conv.id) },
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                if (convAgents.size > 1) {
                                    Box(modifier = Modifier.width(54.dp).height(46.dp)) {
                                        StitchCharacterAvatar(
                                            label = convAgents[0].name,
                                            accentHex = convAgents[0].avatar.color,
                                            shapeName = convAgents[0].avatar.shape,
                                            imageUrl = convAgents[0].avatar.imageUrl,
                                            size = 38.dp,
                                            working = convAgents[0].id == busyMember,
                                        )
                                        Box(modifier = Modifier.align(Alignment.BottomEnd)) {
                                            StitchCharacterAvatar(
                                                label = convAgents[1].name,
                                                accentHex = convAgents[1].avatar.color,
                                                shapeName = convAgents[1].avatar.shape,
                                                imageUrl = convAgents[1].avatar.imageUrl,
                                                size = 32.dp,
                                                working = convAgents[1].id == busyMember,
                                            )
                                        }
                                    }
                                } else {
                                    StitchCharacterAvatar(
                                        label = firstAgent?.name ?: conv.title,
                                        accentHex = firstAgent?.avatar?.color,
                                        shapeName = firstAgent?.avatar?.shape,
                                        imageUrl = firstAgent?.avatar?.imageUrl,
                                        size = 48.dp,
                                        working = busyMember != null,
                                        statusDotColor = if (isWaitingConv) s.warning else s.success,
                                    )
                                }
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Text(
                                            text = conv.title.ifBlank { memberNames.joinToString(", ").ifBlank { "Conversation" } },
                                            style = MaterialTheme.typography.titleMedium,
                                            color = s.onSurface,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        if (activeMember != null) {
                                            StitchBadge(
                                                text = if (isWaitingConv) "Needs you" else "Working",
                                                tone = if (isWaitingConv) BadgeTone.WARNING else BadgeTone.SUCCESS,
                                                showDot = !isWaitingConv,
                                            )
                                            Spacer(Modifier.width(6.dp))
                                        }
                                        Text(
                                            text = formatShortTime(conv.updatedAt).ifBlank { conv.kind.uppercase() },
                                            style = MaterialTheme.typography.labelSmall,
                                            color = s.onSurfaceVariant,
                                        )
                                        IconButton(
                                            onClick = { onDeleteConversation(conv) },
                                            modifier = Modifier.size(26.dp),
                                        ) {
                                            Icon(
                                                Icons.Default.DeleteOutline,
                                                contentDescription = "Delete conversation",
                                                tint = s.onSurfaceVariant,
                                                modifier = Modifier.size(15.dp),
                                            )
                                        }
                                    }
                                    Text(
                                        text = if (activeMember != null) {
                                            activeLabel
                                        } else if (conv.kind == "group") {
                                            "Team • ${memberNames.joinToString(", ").ifBlank { "${conv.memberIds.size} members" }}"
                                        } else {
                                            firstAgent?.tagline?.ifBlank { "Direct message with ${firstAgent.name}" } ?: "Direct message"
                                        },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = if (activeMember != null) {
                                            if (isWaitingConv) s.warning else s.primary
                                        } else {
                                            s.onSurfaceVariant
                                        },
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }

                    items(filteredInboxRooms, key = { "inbox_${it.id}" }) { room ->
                        StitchCard(
                            modifier = Modifier
                                .fillMaxWidth()
                                .animateItem(),
                            onClick = { vm.openInboxRoom(room.id) },
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.Top,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(44.dp)
                                        .clip(CircleShape)
                                        .background(s.surfaceContainer),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        imageVector = if (room.agentTriggerMode == "watch") Icons.Default.Visibility else Icons.Default.Group,
                                        contentDescription = null,
                                        tint = s.onSurfaceVariant,
                                        modifier = Modifier.size(22.dp),
                                    )
                                }
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Text(
                                            text = room.title.ifBlank { "Shared Room" },
                                            style = MaterialTheme.typography.titleMedium,
                                            color = s.onSurface,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                            if (room.pendingApprovalCount > 0) {
                                                StitchBadge(
                                                    text = "${room.pendingApprovalCount} approval",
                                                    tone = BadgeTone.WARNING,
                                                )
                                            } else if (room.agentTriggerMode == "watch") {
                                                StitchBadge(text = "Watch", tone = BadgeTone.PRIMARY)
                                            }
                                        }
                                    }
                                    Text(
                                        text = buildString {
                                            append("Shared Inbox • ${room.memberIds.size} guests • ${room.activeAgentIds.size} agents")
                                            val items = room.noteCount + room.openTaskCount
                                            if (items > 0) append(" • $items notes/tasks")
                                        },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = s.onSurfaceVariant,
                                        maxLines = 2,
                                    )
                                }
                            }
                        }
                    }
                }

                // Quick LiveKit Voice Bar (exact Stitch rounded-full bar)
                item(key = "voice_bar") {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(CircleShape)
                            .background(s.surfaceContainerLow)
                            .border(1.dp, s.outlineVariant, CircleShape)
                            .stitchPressBounce(pressedScale = 0.97f) { vm.startCoworkVoiceCall() }
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            modifier = Modifier.weight(1f),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(36.dp)
                                    .clip(CircleShape)
                                    .background(s.primary),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Default.Call, contentDescription = null, tint = s.onPrimary, modifier = Modifier.size(18.dp))
                            }
                            Column {
                                Text("Voice check-in with Chief", style = MaterialTheme.typography.labelLarge, color = s.onSurface)
                                Text("Ask, steer, or queue without stopping runs", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                            }
                        }
                        Icon(Icons.Default.ChevronRight, contentDescription = null, tint = s.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

/** Stitch AI Teammates Roster 2-Column Grid (ai_teammates_roster/code.html). */
@Composable
private fun TeammatesRosterScreen(
    state: AppUiState,
    onBack: () -> Unit,
    onNewTeammate: () -> Unit,
    onOpenTemplates: () -> Unit,
    onEditTeammate: (Teammate) -> Unit,
    onOpenProfile: (Teammate) -> Unit,
    onStartDm: (Teammate) -> Unit,
    onVoiceCall: (Teammate) -> Unit,
) {
    val s = LocalStitchPalette.current
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface)
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                StitchCircleIconButton(icon = Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", onClick = onBack)
                Column {
                    Text("AI Teammates", style = MaterialTheme.typography.headlineSmall, color = s.onSurface)
                    Text("${state.teammates.size} active profiles", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                StitchSecondaryButton(text = "Templates", outlined = true, onClick = onOpenTemplates)
                StitchPrimaryButton(text = "New", icon = Icons.Default.PersonAdd, onClick = onNewTeammate)
            }
        }
        HorizontalDivider(color = s.outlineVariant)

        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(state.teammates.chunked(2)) { pair ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    pair.forEach { ag ->
                        StitchCard(
                            modifier = Modifier.weight(1f),
                            onClick = { onOpenProfile(ag) },
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.Top,
                                ) {
                                    val charSpec = resolveOfficialCharacter(ag.avatar.shape, ag.avatar.color, ag.name)
                                    StitchCharacterAvatar(
                                        label = ag.name,
                                        accentHex = ag.avatar.color,
                                        shapeName = ag.avatar.shape,
                                        imageUrl = ag.avatar.imageUrl,
                                        size = 54.dp,
                                        floating = true,
                                        statusDotColor = s.success,
                                    )
                                    StitchBadge(
                                        text = if (ag.chiefOfStaff) "Chief" else charSpec.displayName,
                                        tone = BadgeTone.NEUTRAL,
                                    )
                                }
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(ag.name, style = MaterialTheme.typography.titleMedium, color = s.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        ag.tagline.ifBlank { "AI Teammate" },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = s.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(s.surfaceContainerLow)
                                            .padding(vertical = 4.dp, horizontal = 4.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(
                                            text = ag.model?.substringAfterLast('/')?.take(8) ?: "Default",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = s.onSurfaceVariant,
                                            maxLines = 1,
                                        )
                                    }
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(s.surfaceContainerLow)
                                            .padding(vertical = 4.dp, horizontal = 4.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(
                                            text = if (ag.useHostComputer) "Local" else "Cloud",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = s.onSurfaceVariant,
                                            maxLines = 1,
                                        )
                                    }
                                }
                                HorizontalDivider(color = s.outlineVariant)
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    StitchCircleIconButton(
                                        icon = if (ag.chiefOfStaff) Icons.Default.Call else Icons.Default.ChatBubble,
                                        contentDescription = if (ag.chiefOfStaff) "Voice call" else "Message",
                                        onClick = { if (ag.chiefOfStaff) onVoiceCall(ag) else onStartDm(ag) },
                                        size = 36.dp,
                                    )
                                    Box(
                                        modifier = Modifier
                                            .clip(CircleShape)
                                            .background(s.surfaceContainerLow)
                                            .clickable { onEditTeammate(ag) }
                                            .padding(horizontal = 12.dp, vertical = 6.dp),
                                    ) {
                                        Text("Edit", style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                    }
                                }
                            }
                        }
                    }
                    if (pair.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}

/**
 * Full-bleed Cowork Chat with FLOATING character avatar, FLOATING circular action buttons,
 * FLOATING pill composer, auto-scroll to latest message, and inline-only document previews.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CoworkChatScreen(
    state: AppUiState,
    vm: GituAppViewModel,
) {
    val s = LocalStitchPalette.current
    val clipboard = LocalClipboardManager.current
    val convId = state.selectedConversationId ?: return
    val conv = state.conversations.firstOrNull { it.id == convId }
    val view = state.activeTeamView
    val context = LocalContext.current
    val voiceState by vm.voiceState.collectAsStateWithLifecycle()
    var composer by remember { mutableStateOf("") }
    var delivery by remember(convId) { mutableStateOf("steer") }
    // A widget action stages its prompt here so the user reviews and sends it.
    LaunchedEffect(state.composerPrefill) {
        val prefill = state.composerPrefill ?: return@LaunchedEffect
        composer = if (composer.isBlank()) prefill else composer + "\n\n" + prefill
        vm.clearComposerPrefill()
    }
    var showNewThreadDialog by remember { mutableStateOf(false) }
    var showTagFolderDialog by remember { mutableStateOf(false) }
    var showWorkbenchDialog by remember { mutableStateOf(false) }
    var workbenchInitialWidgetId by remember { mutableStateOf<String?>(null) }
    // A home-screen widget tap asks for its panel to open once the chat is here.
    LaunchedEffect(state.pendingWidgetPanelId) {
        val panelId = state.pendingWidgetPanelId ?: return@LaunchedEffect
        workbenchInitialWidgetId = panelId
        showWorkbenchDialog = true
        vm.consumeWidgetPanelTarget()
    }
    var inlineMailAgentId by remember { mutableStateOf<String?>(null) }
    var inlineApiKeyConnect by remember { mutableStateOf<Triple<String, ConnectedServiceItem, String>?>(null) }
    var editingMessage by remember { mutableStateOf<TeamMessage?>(null) }
    var deletingMessage by remember { mutableStateOf<TeamMessage?>(null) }
    var fullViewMessage by remember { mutableStateOf<TeamMessage?>(null) }
    var showCamera by remember { mutableStateOf(false) }

    val filePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments(),
    ) { uris: List<Uri> ->
        uris.forEach { uri ->
            runCatching {
                val cr = context.contentResolver
                val mime = cr.getType(uri) ?: "application/octet-stream"
                var fileName = "attachment"
                var sizeBytes = -1L
                cr.query(
                    uri,
                    arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                    null,
                    null,
                    null,
                )?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (nameIndex >= 0) fileName = cursor.getString(nameIndex) ?: fileName
                        val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                        if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) sizeBytes = cursor.getLong(sizeIndex)
                    }
                }
                if (sizeBytes <= 0) {
                    sizeBytes = runCatching {
                        cr.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1L
                    }.getOrDefault(-1L)
                }
                if (sizeBytes <= 0) {
                    sizeBytes = runCatching {
                        cr.openFileDescriptor(uri, "r")?.use { it.statSize } ?: -1L
                    }.getOrDefault(-1L)
                }
                if (sizeBytes <= 0) {
                    vm.reportAttachmentError("Could not determine the size of $fileName. Choose it from device storage and try again.")
                } else {
                    vm.addPendingAttachmentFromUri(uri, fileName, mime, sizeBytes)
                }
            }.onFailure { error ->
                vm.reportAttachmentError(error.message ?: "Could not read the selected file.")
            }
        }
    }

    if (showCamera) {
        CameraCaptureDialog(
            onDismiss = { showCamera = false },
            onCaptured = { file ->
                showCamera = false
                vm.addPendingAttachmentFromFile(file, file.name, "image/jpeg", file.length())
            },
        )
    }

    val members = conv?.memberIds.orEmpty().mapNotNull { id -> state.teammates.firstOrNull { it.id == id } }
    val primaryAgent = members.firstOrNull()
    val isGroupChat = conv?.kind == "group" || members.size > 1
    val showSideAgentAvatar = isGroupChat

    val activeBubbleColor = remember(primaryAgent, s.primary) {
        if (primaryAgent != null) {
            parseHexColor(
                resolveCharacterColorHex(primaryAgent.avatar.shape, primaryAgent.avatar.color, primaryAgent.name),
                fallback = s.primary,
            )
        } else {
            s.primary
        }
    }
    val activeBubbleInk = remember(activeBubbleColor) { contrastInkFor(activeBubbleColor) }
    val artifactById = remember(view?.artifacts) {
        view?.artifacts.orEmpty().associateBy { it.id }
    }
    val visibleMessages = remember(view?.messages) {
        view?.messages.orEmpty().filterNot { it.isVoiceOnly }
    }
    val messageById = remember(visibleMessages) {
        visibleMessages.associateBy { it.id }
    }
    // Only show open/pending request cards — once accepted, approved, answered, declined, or swiped they smoothly disappear!
    val visibleRequests = remember(view?.requests, state.settledRequestIds) {
        view?.requests.orEmpty().filter { req ->
            val isOpen = req.status == "open" || req.status == "pending"
            req.hiddenAt.isNullOrBlank() && isOpen && req.id !in state.settledRequestIds
        }
    }

    // Active In-Chat Computer & Handoff detection (matching Web ui-cowork-computer.ts)
    val openHandoffRequest = remember(visibleRequests) {
        visibleRequests.firstOrNull { it.desktopHandoff }
    }
    val computerAgent = remember(state.inlineComputerAgentId, openHandoffRequest, members, state.teammates, primaryAgent) {
        state.inlineComputerAgentId?.let { id ->
            members.firstOrNull { it.id == id } ?: state.teammates.firstOrNull { it.id == id }
        } ?: openHandoffRequest?.agentId?.let { id ->
            members.firstOrNull { it.id == id } ?: state.teammates.firstOrNull { it.id == id }
        } ?: primaryAgent
    }
    val computerStatus = computerAgent?.id?.let { state.agentComputers[it] }
    val hasComputerHandoff = openHandoffRequest != null ||
        computerStatus?.isUserControl == true ||
        !computerStatus?.handoff?.reason.isNullOrBlank()
    val agentUsingDesktop = view?.busy == true && view.progresses.any {
        it.tool == "desktop_input" || it.tool == "desktop_screenshot"
    }
    val autoComputerDismissKey = "${convId}:${openHandoffRequest?.id ?: computerStatus?.control ?: "auto"}"
    val showInlineComputer = computerAgent != null && (
        state.inlineComputerAgentId == computerAgent.id ||
            ((hasComputerHandoff || agentUsingDesktop) && state.inlineComputerDismissedKey != autoComputerDismissKey)
        )

    // Interleave messages & open inline request cards chronologically.
    // Keys are forced unique so duplicate ids from the server never crash LazyColumn.
    val timelineEntries = remember(visibleMessages, visibleRequests) {
        val list = mutableListOf<Pair<String, Any>>()
        visibleMessages.forEach { m -> list.add((m.ts.ifBlank { "0" }) to m) }
        visibleRequests.forEach { r -> list.add((r.createdAt.ifBlank { "9999-12-31T23:59:59Z" }) to r) }
        list.sortBy { it.first }
        val usedKeys = HashSet<String>(list.size)
        list.map { (ts, entry) ->
            val rawKey = when (entry) {
                is TeamMessage -> "m_${entry.id}_${entry.revision}"
                is TeamRequest -> "req_${entry.id}_${entry.status}"
                else -> "entry_${entry.hashCode()}"
            }
            var key = rawKey
            var suffix = 0
            while (!usedKeys.add(key)) {
                suffix++
                key = "${rawKey}_$suffix"
            }
            CoworkTimelineEntry(key = key, ts = ts, entry = entry)
        }
    }

    val uriHandler = LocalUriHandler.current
    LaunchedEffect(state.pendingOAuthUrl) {
        val url = state.pendingOAuthUrl
        if (!url.isNullOrBlank() && (url.startsWith("http://") || url.startsWith("https://"))) {
            runCatching { uriHandler.openUri(url) }
            vm.clearPendingOAuthUrl()
        }
    }

    // Deduplicate threads by id so "#main" never appears twice while preserving real threads
    val uniqueThreads = remember(view?.threads) {
        GituAppViewModel.uniqueConversationThreads(view?.threads.orEmpty())
    }

    val listState = rememberLazyListState()
    LaunchedEffect(convId, state.selectedThreadId, timelineEntries.size, showInlineComputer) {
        val lastIdx = listState.layoutInfo.totalItemsCount - 1
        if (lastIdx >= 0 && (timelineEntries.isNotEmpty() || showInlineComputer)) {
            val firstVisible = listState.layoutInfo.visibleItemsInfo.firstOrNull()?.index ?: 0
            if (lastIdx - firstVisible > 12) listState.scrollToItem(lastIdx) else listState.animateScrollToItem(lastIdx)
        }
    }

    val pullState = rememberPullToRefreshState()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface),
    ) {
        // 1. FULL-BLEED SCROLLABLE CHAT STREAM WITH PULL-TO-REFRESH
        PullToRefreshBox(
            isRefreshing = state.isRefreshing,
            onRefresh = { vm.pullRefreshActiveConversation() },
            state = pullState,
            indicator = {
                PullToRefreshDefaults.Indicator(
                    state = pullState,
                    isRefreshing = state.isRefreshing,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 120.dp),
                )
            },
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(
                    top = 128.dp,
                    bottom = if (state.referencedMessageIds.isNotEmpty()) 142.dp else 112.dp,
                    start = 12.dp,
                    end = 12.dp,
                ),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                items(
                    items = timelineEntries,
                    key = { it.key },
                ) { timelineEntry ->
                    val entry = timelineEntry.entry
                    when (entry) {
                        is TeamMessage -> {
                            val attachedArtifacts = entry.artifactIds.orEmpty().mapNotNull { artifactById[it] }
                            StitchChatMessageRow(
                                msg = entry,
                                teammates = state.teammates,
                                showAgentAvatar = showSideAgentAvatar,
                                isReferenced = entry.id in state.referencedMessageIds,
                                userBubbleColor = activeBubbleColor,
                                userBubbleInk = activeBubbleInk,
                                attachedArtifacts = attachedArtifacts,
                                artifactUrlFor = { artId -> vm.artifactInlineUrl(artId) },
                                onPreviewArtifact = { art -> vm.openArtifactPreview(art.id, art.name) },
                                onSendAction = { prompt -> vm.sendTeamMessage(prompt) },
                                onOpenRun = { runId ->
                                    vm.closeConversation()
                                    vm.selectTab(MainTab.CODING)
                                    vm.openRun(runId)
                                },
                                onCopyMessage = { text -> clipboard.setText(AnnotatedString(text)) },
                                onEditMessage = { m -> editingMessage = m },
                                onRetryMessage = { m -> vm.retryTeamMessage(m.id, m.attempt) },
                                onReferenceMessage = { m -> vm.toggleReferencedMessage(m.id) },
                                onOpenFullView = { m -> fullViewMessage = m },
                                onDeleteMessage = { m -> deletingMessage = m },
                                modifier = Modifier.animateItem(),
                            )
                        }
                        is TeamRequest -> {
                            val svcSpec = entry.appConnection?.let { app ->
                                state.connectedApps.services.firstOrNull { it.slug.equals(app.service, ignoreCase = true) }
                            }
                            val alreadyActive = entry.appConnection?.let { app ->
                                (state.connectedApps.accounts + state.connectedApps.mail.accounts).any {
                                    it.toolkit.equals(app.service, ignoreCase = true) && !it.disabled && it.status.equals("ACTIVE", ignoreCase = true)
                                }
                            } == true
                            val matchingAvailable = entry.appConnection?.let { app ->
                                (state.connectedApps.availableAccounts + state.connectedApps.mail.available).firstOrNull {
                                    it.toolkit.equals(app.service, ignoreCase = true) && !it.disabled && it.status.equals("ACTIVE", ignoreCase = true)
                                }
                            }
                            val appApproval = remember(entry) { parseAppApprovalAction(entry) }
                            val quickQuestionAnswer = entry.recommended?.takeIf { it.isNotBlank() }
                                ?: entry.options.firstOrNull()?.takeIf { it.isNotBlank() }

                            val (enableAcceptSwipe, swipeAcceptLabel) = when {
                                entry.appConnection != null -> true to (if (matchingAvailable != null) "Assign" else "Connect")
                                entry.kind == "permission" -> true to "Allow"
                                entry.kind == "recommendation" -> true to "Accept"
                                appApproval != null -> true to "Approve"
                                entry.desktopHandoff -> true to "Open computer"
                                entry.kind == "question" && !quickQuestionAnswer.isNullOrBlank() -> true to quickQuestionAnswer.take(18)
                                else -> false to "Accept"
                            }

                            SwipeableRequestCard(
                                acceptLabel = swipeAcceptLabel,
                                deleteLabel = "Delete",
                                enableAcceptSwipe = enableAcceptSwipe,
                                enableDeleteSwipe = true,
                                onAccept = {
                                    when {
                                        entry.appConnection != null -> {
                                            val app = entry.appConnection
                                            if (matchingAvailable != null) {
                                                vm.assignAppAccount(entry.agentId, matchingAvailable.id)
                                                vm.resolveTeamRequest(entry.id, "accept", "Connected")
                                                true
                                            } else if (app.service.equals("mail", ignoreCase = true)) {
                                                inlineMailAgentId = entry.agentId
                                                false
                                            } else if (svcSpec != null && !svcSpec.supportsDirectOAuth && svcSpec.apiKeyAuthConfig != null) {
                                                inlineApiKeyConnect = Triple(entry.agentId, svcSpec, entry.id)
                                                false
                                            } else {
                                                vm.connectAppService(entry.agentId, app.service, entry.id)
                                                false
                                            }
                                        }
                                        entry.kind == "permission" -> {
                                            vm.resolveTeamRequest(entry.id, "approve")
                                            true
                                        }
                                        entry.kind == "recommendation" -> {
                                            vm.resolveTeamRequest(entry.id, "accept")
                                            true
                                        }
                                        appApproval != null -> {
                                            vm.resolveTeamRequest(entry.id, "accept")
                                            true
                                        }
                                        entry.desktopHandoff -> {
                                            vm.openInlineComputer(entry.agentId)
                                            false
                                        }
                                        entry.kind == "question" && !quickQuestionAnswer.isNullOrBlank() -> {
                                            vm.resolveTeamRequest(entry.id, "answer", quickQuestionAnswer)
                                            true
                                        }
                                        else -> false
                                    }
                                },
                                onDelete = {
                                    vm.deleteTeamRequest(entry.id)
                                    true
                                },
                                modifier = Modifier.animateItem(),
                            ) {
                                StitchTeamRequestCard(
                                    request = entry,
                                    teammate = state.teammates.firstOrNull { it.id == entry.agentId },
                                    showAvatar = showSideAgentAvatar,
                                    servicesCatalog = state.connectedApps.services,
                                    authLink = state.appAuthLinksByRequest[entry.id],
                                    liveConnected = alreadyActive,
                                    availableAccount = matchingAvailable,
                                    onAssignExisting = { agentId, accountId ->
                                        vm.assignAppAccount(agentId, accountId)
                                        vm.resolveTeamRequest(entry.id, "accept", "Connected")
                                    },
                                    onConnectApp = { agentId, service, reqId ->
                                        when {
                                            service.equals("mail", ignoreCase = true) -> inlineMailAgentId = agentId
                                            svcSpec != null && !svcSpec.supportsDirectOAuth && svcSpec.apiKeyAuthConfig != null -> {
                                                inlineApiKeyConnect = Triple(agentId, svcSpec, reqId)
                                            }
                                            else -> vm.connectAppService(agentId, service, reqId)
                                        }
                                    },
                                    onOpenAuthUrl = { url -> runCatching { uriHandler.openUri(url) } },
                                    onManageApps = { agentId -> vm.openConnections(agentId) },
                                    onOpenComputer = { agentId, _ -> vm.openInlineComputer(agentId) },
                                    onOpenLocalLinkSettings = { vm.openLocalLinkSettings() },
                                    onSubmitCredential = { reqId, label, provider, baseUrl, token, valPath, setupJson, values ->
                                        vm.submitInlineCredential(
                                            requestId = reqId,
                                            label = label,
                                            provider = provider,
                                            baseUrl = baseUrl,
                                            token = token,
                                            validationPath = valPath,
                                            setupJson = setupJson,
                                            values = values,
                                        )
                                    },
                                    onProbeSshHostKey = { reqId, baseUrl, onRes ->
                                        vm.probeSshHostKey(reqId, baseUrl, onRes)
                                    },
                                    onSubmitSshCredential = { reqId, label, baseUrl, password, fp ->
                                        vm.submitSshCredential(reqId, label, baseUrl, password, fp)
                                    },
                                    onSubmitBrowserAuth = { reqId, setupJson, values, terms ->
                                        vm.submitBrowserAuth(reqId, setupJson, values, terms)
                                    },
                                    onAction = { action, resp, reviewedArgs, rememberChief, chiefPat, chiefScope ->
                                        vm.resolveTeamRequest(
                                            requestId = entry.id,
                                            action = action,
                                            response = resp,
                                            reviewedArgs = reviewedArgs,
                                            rememberForChief = rememberChief,
                                            chiefPattern = chiefPat,
                                            chiefScope = chiefScope,
                                        )
                                    },
                                )
                            }
                        }
                    }
                }

                // Live Interactive In-Chat Computer & Handoff Panel (directly inside chat, matching Web!)
                if (showInlineComputer && computerAgent != null) {
                    item(key = "inline_computer_${computerAgent.id}") {
                        InChatComputerPanel(
                            teammate = computerAgent,
                            computer = computerStatus,
                            busy = computerAgent.id in state.computerActionBusy,
                            handoffActive = hasComputerHandoff,
                            handoffReason = openHandoffRequest?.detail.orEmpty().ifBlank {
                                computerStatus?.handoff?.reason.orEmpty()
                            },
                            computerViewUrl = vm.agentComputerViewUrl(computerAgent.id, preview = false),
                            serverBrowserViewUrl = vm.serverBrowserViewUrl(computerAgent.id),
                            hostDesktopViewUrl = vm.hostDesktopViewUrl(computerAgent.id, preview = false),
                            hostDesktopStatus = state.hostDesktopStatus,
                            hostDesktopBusy = state.hostDesktopBusy,
                            authHeaders = vm.mediaAuthHeaders(),
                            onSyncCookies = { wv -> vm.syncCookiesForWebView(wv) },
                            onAction = { action -> vm.performComputerAction(computerAgent.id, action) },
                            onLaunchApp = { app -> vm.launchComputerApp(computerAgent.id, app) },
                            onServerBrowserControl = { action -> vm.performServerBrowserControl(computerAgent.id, action) },
                            onHostDesktopAction = { action -> vm.performHostDesktopAction(action, agentId = computerAgent.id) },
                            teachingActive = state.teachingAgentId == computerAgent.id,
                            onToggleTeach = { cancel -> vm.toggleTeacherMode(computerAgent.id, cancel) },
                            onExpandFullscreen = { vm.openLiveDesktop(computerAgent.id, computerAgent.name) },
                            onClose = { vm.closeInlineComputer(autoComputerDismissKey) },
                            screenHeight = 330.dp,
                            modifier = Modifier.animateItem(),
                        )
                    }
                }

                // Live Working Indicator (rich animated clay character + active app/website scanner badge)
                val activeProgresses = view?.progresses.orEmpty().filter {
                    !it.text.isNullOrBlank() || !it.tool.isNullOrBlank() || !it.appService.isNullOrBlank() || !it.webUrl.isNullOrBlank()
                }
                if (activeProgresses.isNotEmpty()) {
                    itemsIndexed(
                        items = activeProgresses,
                        key = { pIdx, prog -> "prog_${prog.agentId ?: "agent"}_$pIdx" },
                    ) { _, prog ->
                        val progAgent = state.teammates.firstOrNull {
                            it.id == prog.agentId || it.name.equals(prog.agentName, ignoreCase = true)
                        }
                        RichWorkingIndicator(
                            agentName = prog.agentName.ifBlank { progAgent?.name ?: "AI" },
                            accentHex = progAgent?.avatar?.color,
                            shapeName = progAgent?.avatar?.shape,
                            imageUrl = progAgent?.avatar?.imageUrl,
                            progress = prog,
                        )
                    }
                } else if (view?.busy == true) {
                    item(key = "prog_busy") {
                        RichWorkingIndicator(
                            agentName = primaryAgent?.name ?: "AI",
                            accentHex = primaryAgent?.avatar?.color,
                            shapeName = primaryAgent?.avatar?.shape,
                            imageUrl = primaryAgent?.avatar?.imageUrl,
                            progress = null,
                            fallbackText = view.working?.ifBlank { "Working…" } ?: "Working…",
                        )
                    }
                }
            }
        }

        // 2. FLOATING TOP OVERLAY: Compact Scrim + Floating Character + Floating Action Buttons
        Column(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(
                        colorStops = arrayOf(
                            0.0f to s.surface.copy(alpha = 0.94f),
                            0.72f to s.surface.copy(alpha = 0.72f),
                            1.0f to Color.Transparent,
                        ),
                    ),
                )
                .statusBarsPadding()
                .padding(horizontal = 12.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Box(modifier = Modifier.fillMaxWidth()) {
                // Floating Back Button (left)
                Box(
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(top = 4.dp)
                        .shadow(6.dp, CircleShape),
                ) {
                    StitchCircleIconButton(
                        icon = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Back",
                        outlined = true,
                        size = 36.dp,
                        onClick = { vm.closeConversation() },
                    )
                }

                // Floating Character Avatar + Compact Frosted Pill Title (tap to open Agent Profile!)
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .clickable(enabled = primaryAgent != null) {
                            primaryAgent?.let { vm.openAgentProfile(it.id) }
                        },
                ) {
                    if (members.size > 1) {
                        Row(horizontalArrangement = Arrangement.spacedBy((-10).dp)) {
                            members.take(3).forEach { ag ->
                                StitchCharacterAvatar(
                                    label = ag.name,
                                    accentHex = ag.avatar.color,
                                    shapeName = ag.avatar.shape,
                                    imageUrl = ag.avatar.imageUrl,
                                    size = 38.dp,
                                    floating = true,
                                    working = view?.busy == true,
                                    statusDotColor = s.success,
                                )
                            }
                        }
                    } else {
                        StitchCharacterAvatar(
                            label = primaryAgent?.name ?: conv?.title ?: "AI",
                            accentHex = primaryAgent?.avatar?.color,
                            shapeName = primaryAgent?.avatar?.shape,
                            imageUrl = primaryAgent?.avatar?.imageUrl,
                            size = 44.dp,
                            floating = true,
                            working = view?.busy == true,
                            statusDotColor = s.success,
                        )
                    }

                    // Floating frosted title pill
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.90f),
                        border = androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 3.dp,
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                        ) {
                            Box(modifier = Modifier.size(6.dp).clip(CircleShape).background(s.success))
                            Text(
                                text = conv?.title?.ifBlank { primaryAgent?.name ?: "Cowork" } ?: "Cowork",
                                style = MaterialTheme.typography.labelMedium,
                                color = s.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            if (view?.busy == true) {
                                Text(
                                    text = "• working",
                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                    color = s.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }

                // Floating Action Buttons (right: In-Chat Computer w/ live dot, Voice Call)
                Row(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    computerAgent?.let { ag ->
                        Box {
                            Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                                StitchCircleIconButton(
                                    icon = Icons.Default.DesktopWindows,
                                    contentDescription = if (showInlineComputer) "Hide computer" else "Open computer in chat",
                                    primary = showInlineComputer,
                                    outlined = !showInlineComputer,
                                    size = 36.dp,
                                    onClick = {
                                        if (showInlineComputer) {
                                            vm.closeInlineComputer(autoComputerDismissKey)
                                        } else {
                                            vm.openInlineComputer(ag.id)
                                        }
                                    },
                                )
                            }
                            if (hasComputerHandoff || computerStatus?.isRunning == true) {
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.TopEnd)
                                        .size(10.dp)
                                        .clip(CircleShape)
                                        .background(if (hasComputerHandoff) activeBubbleColor else s.success)
                                        .border(1.5.dp, s.surface, CircleShape),
                                )
                            }
                        }
                    }
                    Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                        StitchCircleIconButton(
                            icon = Icons.Default.Call,
                            contentDescription = "Voice call",
                            primary = true,
                            size = 36.dp,
                            onClick = {
                                if (voiceState.active && voiceState.minimized) {
                                    vm.setVoiceMinimized(false)
                                } else {
                                    vm.startCoworkVoiceCall(
                                        conversationId = state.selectedConversationId,
                                        threadId = state.selectedThreadId,
                                        agentId = primaryAgent?.id,
                                    )
                                }
                            },
                        )
                    }
                }
            }

            // Floating Topic Threads, Workbench & Tagged Folders Pills
            val taggedFolders = view?.folders.orEmpty()
            val workbenchCount = (view?.missions?.count { it.status == "running" || it.status == "blocked" || it.status == "paused" } ?: 0) +
                (view?.widgets?.count { !it.isArchived } ?: 0) +
                (view?.codingTasks?.count { it.status == "running" || it.needsAttention } ?: 0)
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    shape = CircleShape,
                    color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                    border = androidx.compose.foundation.BorderStroke(1.dp, if (workbenchCount > 0) s.primary else s.outlineVariant),
                    shadowElevation = 3.dp,
                    modifier = Modifier.stitchPressBounce(pressedScale = 0.93f) { showWorkbenchDialog = true },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Default.DashboardCustomize, contentDescription = "Workbench", tint = s.primary, modifier = Modifier.size(13.dp))
                        Text(
                            text = if (workbenchCount > 0) "Workbench ($workbenchCount)" else "Workbench",
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                            color = s.primary,
                        )
                    }
                }
                val activeMission = view?.missions?.firstOrNull { it.status == "blocked" }
                    ?: view?.missions?.firstOrNull { it.status == "running" }
                    ?: view?.missions?.firstOrNull { it.status == "paused" }
                if (activeMission != null) {
                    val mColor = when (activeMission.status) {
                        "blocked" -> s.error
                        "running" -> s.primary
                        else -> s.onSurfaceVariant
                    }
                    val mLabel = when (activeMission.status) {
                        "blocked" -> "Mission needs input"
                        "paused" -> "Mission paused"
                        else -> "Mission ${activeMission.turns}/${activeMission.maxTurns}"
                    }
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = androidx.compose.foundation.BorderStroke(1.dp, mColor),
                        shadowElevation = 3.dp,
                        modifier = Modifier.stitchPressBounce(pressedScale = 0.93f) { showWorkbenchDialog = true },
                    ) {
                        Text(
                            text = mLabel,
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                            color = mColor,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                        )
                    }
                }
                view?.codingTasks?.firstOrNull { it.status == "running" || it.needsAttention }?.let { codingTask ->
                    Surface(
                        shape = CircleShape,
                        color = if (codingTask.needsAttention) s.tertiaryContainer else s.primary.copy(alpha = 0.14f),
                        border = androidx.compose.foundation.BorderStroke(1.dp, if (codingTask.needsAttention) s.tertiary else s.primary),
                        shadowElevation = 3.dp,
                        modifier = Modifier.clickable { vm.openCodingRunFromCowork(codingTask.runId) },
                    ) {
                        Text(
                            text = if (codingTask.needsAttention) "Coding needs input →" else "Coding: running →",
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                            color = if (codingTask.needsAttention) s.onTertiaryContainer else s.primary,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                        )
                    }
                }
                uniqueThreads.forEach { thread ->
                    val selected = state.selectedThreadId == thread.id
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        StitchThreadPill(
                            label = "#${thread.title}",
                            selected = selected,
                        ) { vm.switchThread(thread.id) }
                        if (selected && thread.id != "main") {
                            Box(
                                modifier = Modifier
                                    .size(20.dp)
                                    .clip(CircleShape)
                                    .background(s.surfaceContainerLow)
                                    .clickable { vm.deleteTeamThread(convId, thread.id) },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Default.Close, contentDescription = "Delete topic", tint = s.error, modifier = Modifier.size(12.dp))
                            }
                        }
                    }
                }
                if (uniqueThreads.size == 1) {
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 3.dp,
                        modifier = Modifier.stitchPressBounce(pressedScale = 0.93f) { showNewThreadDialog = true },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Default.Add, contentDescription = "New thread", tint = s.primary, modifier = Modifier.size(13.dp))
                            Text(
                                text = "New thread",
                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                color = s.primary,
                            )
                        }
                    }
                } else {
                    Box(
                        modifier = Modifier
                            .size(24.dp)
                            .shadow(3.dp, CircleShape)
                            .clip(CircleShape)
                            .background(s.surfaceContainerLowest)
                            .border(1.dp, s.outlineVariant, CircleShape)
                            .stitchPressBounce(pressedScale = 0.88f) { showNewThreadDialog = true },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Default.Add, contentDescription = "New thread", tint = s.primary, modifier = Modifier.size(14.dp))
                    }
                }
                taggedFolders.forEach { folder ->
                    val label = folder.label?.ifBlank { folder.path.substringAfterLast('/').substringAfterLast('\\') }
                        ?: folder.path.substringAfterLast('/').substringAfterLast('\\')
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 3.dp,
                        modifier = Modifier.clickable { vm.removeConversationFolder(folder.id) },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Default.Folder, contentDescription = null, tint = s.primary, modifier = Modifier.size(12.dp))
                            Text(label, style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp), color = s.onSurface)
                            Icon(Icons.Default.Close, contentDescription = "Remove folder", tint = s.onSurfaceVariant, modifier = Modifier.size(11.dp))
                        }
                    }
                }
            }
        }

        // 3. FLOATING BOTTOM COMPOSER OVERLAY
        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(
                        colorStops = arrayOf(
                            0.0f to Color.Transparent,
                            0.35f to s.surface.copy(alpha = 0.85f),
                            1.0f to s.surface.copy(alpha = 0.98f),
                        ),
                    ),
                )
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            // Referenced message chips (matching Web cwReferences)
            if (state.referencedMessageIds.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    state.referencedMessageIds.forEach { refId ->
                        val refMsg = messageById[refId]
                        val snippet = refMsg?.text?.replace('\n', ' ')?.trim()?.take(28)?.ifBlank { "Message" } ?: "Referenced message"
                        val author = if (refMsg?.role == "user") "You" else refMsg?.agentName?.ifBlank { "Agent" } ?: "Ref"
                        Surface(
                            shape = CircleShape,
                            color = s.surfaceContainerLowest.copy(alpha = 0.96f),
                            border = androidx.compose.foundation.BorderStroke(1.dp, activeBubbleColor),
                            shadowElevation = 2.dp,
                            modifier = Modifier.clickable { vm.removeReferencedMessage(refId) },
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                Icon(Icons.Default.FormatQuote, contentDescription = null, tint = activeBubbleColor, modifier = Modifier.size(13.dp))
                                Text(
                                    text = "$author: $snippet",
                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                    color = s.onSurface,
                                    maxLines = 1,
                                )
                                Icon(Icons.Default.Close, contentDescription = "Remove reference", tint = s.onSurfaceVariant, modifier = Modifier.size(12.dp))
                            }
                        }
                    }
                }
            }

            // Pending file/photo attachment chips
            if (state.pendingAttachments.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    state.pendingAttachments.forEachIndexed { idx, att ->
                        val uploading = att.error == null && att.progress < 1f
                        val failed = att.error != null
                        Surface(
                            shape = CircleShape,
                            color = s.surfaceContainerLowest.copy(alpha = 0.95f),
                            border = androidx.compose.foundation.BorderStroke(
                                1.dp,
                                when {
                                    failed -> s.error
                                    uploading -> s.outline
                                    else -> s.primary
                                },
                            ),
                            shadowElevation = 2.dp,
                            modifier = Modifier.clickable { vm.removePendingAttachment(idx) },
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                Icon(
                                    imageVector = when {
                                        att.mime.startsWith("image/") -> Icons.Default.Image
                                        att.mime.startsWith("video/") -> Icons.Default.Videocam
                                        else -> Icons.Default.AttachFile
                                    },
                                    contentDescription = null,
                                    tint = if (failed) s.error else s.primary,
                                    modifier = Modifier.size(13.dp),
                                )
                                Text(
                                    text = att.name.take(22),
                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                    color = s.onSurface,
                                    maxLines = 1,
                                )
                                if (uploading) {
                                    Text(
                                        text = "${(att.progress * 100).toInt()}%",
                                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                                        color = s.onSurfaceVariant,
                                    )
                                } else if (failed) {
                                    Icon(
                                        imageVector = Icons.Default.ErrorOutline,
                                        contentDescription = "Upload failed",
                                        tint = s.error,
                                        modifier = Modifier.size(12.dp),
                                    )
                                }
                                Icon(Icons.Default.Close, contentDescription = "Remove", tint = s.onSurfaceVariant, modifier = Modifier.size(12.dp))
                            }
                        }
                    }
                }
                val failedAttachment = state.pendingAttachments.firstOrNull { it.error != null }
                if (failedAttachment != null) {
                    Text(
                        text = failedAttachment.error ?: "Attachment upload failed.",
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                        color = s.error,
                        modifier = Modifier.padding(horizontal = 4.dp),
                    )
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                members.forEach { ag ->
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 2.dp,
                        modifier = Modifier.stitchPressBounce(pressedScale = 0.94f) {
                            composer = if (composer.isBlank()) "@${ag.name} " else "$composer @${ag.name} "
                        },
                    ) {
                        Text(
                            text = "@${ag.name}",
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                            color = s.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                        )
                    }
                }
                Surface(
                    shape = CircleShape,
                    color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                    border = androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                    shadowElevation = 2.dp,
                    modifier = Modifier.stitchPressBounce(pressedScale = 0.94f) { showTagFolderDialog = true },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Default.CreateNewFolder, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(13.dp))
                        Text("Tag folder", style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp), color = s.onSurfaceVariant)
                    }
                }
                if (composer.isNotBlank()) {
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = androidx.compose.foundation.BorderStroke(1.dp, s.primary),
                        shadowElevation = 2.dp,
                        modifier = Modifier.stitchPressBounce(pressedScale = 0.94f) {
                            if (!state.refiningPrompt) {
                                vm.refinePrompt(composer, "chat") { composer = it }
                            }
                        },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Default.AutoAwesome, contentDescription = null, tint = s.primary, modifier = Modifier.size(13.dp))
                            Text(
                                text = if (state.refiningPrompt) "Refining…" else "Refine",
                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                color = s.primary,
                            )
                        }
                    }
                }
                Spacer(Modifier.weight(1f))
                Surface(
                    shape = CircleShape,
                    color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                    border = androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                    shadowElevation = 2.dp,
                    modifier = Modifier.stitchPressBounce(pressedScale = 0.94f) {
                        if (voiceState.active && voiceState.minimized) {
                            vm.setVoiceMinimized(false)
                        } else {
                            vm.startCoworkVoiceCall(
                                conversationId = state.selectedConversationId,
                                threadId = state.selectedThreadId,
                                agentId = primaryAgent?.id,
                            )
                        }
                    },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Default.GraphicEq, contentDescription = null, tint = s.onSurface, modifier = Modifier.size(13.dp))
                        Text("LiveKit", style = MaterialTheme.typography.labelMedium.copy(fontSize = 11.sp), color = s.onSurface)
                    }
                }
            }

            if (composer.startsWith("/")) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf(
                        "/mission " to "Mission",
                        "/research " to "Research",
                        "/code " to "Coding task",
                        "/status" to "Status check",
                    ).forEach { (cmd, desc) ->
                        Surface(
                            shape = CircleShape,
                            color = s.surfaceContainerLow,
                            border = androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                            modifier = Modifier.clickable { composer = cmd },
                        ) {
                            Text(
                                text = "$cmd · $desc",
                                style = MaterialTheme.typography.labelSmall,
                                color = s.primary,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                            )
                        }
                    }
                }
            }

            AnimatedVisibility(visible = voiceState.active && voiceState.minimized) {
                InlineVoiceActiveRibbon(
                    voiceState = voiceState,
                    onExpand = { vm.setVoiceMinimized(false) },
                    onToggleMute = { vm.toggleVoiceMute() },
                    onEndCall = { vm.endVoiceCall() },
                )
            }

            AnimatedContent(
                targetState = voiceState.active && !voiceState.minimized,
                transitionSpec = {
                    (fadeIn(tween(240)) + expandVertically(
                        animationSpec = spring(dampingRatio = 0.84f, stiffness = Spring.StiffnessMediumLow),
                        expandFrom = Alignment.Bottom,
                    )) togetherWith (fadeOut(tween(180)) + shrinkVertically(
                        animationSpec = spring(stiffness = Spring.StiffnessMedium),
                        shrinkTowards = Alignment.Bottom,
                    ))
                },
                label = "coworkVoiceComposerMorph",
            ) { voiceInlineActive ->
                if (voiceInlineActive) {
                    AnimatedInlineVoiceComposer(
                        voiceState = voiceState,
                        onToggleMute = { vm.toggleVoiceMute() },
                        onToggleSpeaker = { vm.toggleVoiceSpeaker() },
                        onSwitchToTyping = { vm.setVoiceMinimized(true) },
                        onEndCall = { vm.endVoiceCall() },
                        onRetry = { vm.retryVoiceCall() },
                        onOpenByokSetup = { vm.openLiveKitByokSetup() },
                    )
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                            StitchCircleIconButton(
                                icon = Icons.Default.AttachFile,
                                contentDescription = "Attach photo, video, or file",
                                outlined = true,
                                size = 38.dp,
                                onClick = { filePickerLauncher.launch(arrayOf("*/*")) },
                            )
                        }
                        Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                            StitchCircleIconButton(
                                icon = Icons.Default.PhotoCamera,
                                contentDescription = "Take a photo",
                                outlined = true,
                                size = 38.dp,
                                onClick = { showCamera = true },
                            )
                        }
                        Surface(
                            shape = CircleShape,
                            color = s.surfaceContainerLowest.copy(alpha = 0.95f),
                            border = androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                            shadowElevation = 6.dp,
                            modifier = Modifier.weight(1f),
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 14.dp, vertical = 9.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                // Delivery choice appears as soon as you type; it only applies mid-run.
                                if (composer.isNotBlank()) {
                                    Row(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        listOf(
                                            "steer" to "Steer",
                                            "queue" to "Queue",
                                            "question" to "Ask",
                                        ).forEach { (value, label) ->
                                            val active = delivery == value
                                            Surface(
                                                shape = CircleShape,
                                                color = if (active) s.primary else s.surfaceContainerLow,
                                                border = if (active) null else androidx.compose.foundation.BorderStroke(1.dp, s.outlineVariant),
                                                modifier = Modifier.stitchPressBounce(pressedScale = 0.94f) { delivery = value },
                                            ) {
                                                Text(
                                                    text = label,
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = if (active) s.onPrimary else s.onSurfaceVariant,
                                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                                )
                                            }
                                        }
                                    }
                                }
                                Box {
                                    if (composer.isEmpty()) {
                                        Text(
                                            text = if (view?.busy == true) {
                                                when (delivery) {
                                                    "queue" -> "Queue a follow-up…"
                                                    "question" -> "Ask while the team works…"
                                                    else -> "Steer the team…"
                                                }
                                            } else {
                                                "What can I do for you?"
                                            },
                                            style = MaterialTheme.typography.bodySmall,
                                            color = s.onSurfaceVariant,
                                        )
                                    }
                                    BasicTextField(
                                        value = composer,
                                        onValueChange = { composer = it },
                                        textStyle = MaterialTheme.typography.bodySmall.copy(color = s.onSurface),
                                        cursorBrush = SolidColor(s.primary),
                                        maxLines = 4,
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                            }
                        }
                        // Animated Send <-> Stop morphing button
                        val attachmentsUploading = state.pendingAttachments.any { it.uploadId.isNullOrBlank() || it.progress < 1f }
                        val attachmentsFailed = state.pendingAttachments.any { it.error != null }
                        val canSend = (composer.isNotBlank() || state.pendingAttachments.isNotEmpty()) && !attachmentsUploading && !attachmentsFailed
                        val showStop = view?.busy == true && !canSend
                        Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                            AnimatedContent(
                                targetState = showStop,
                                transitionSpec = { (fadeIn() + scaleIn(initialScale = 0.82f)) togetherWith (fadeOut() + scaleOut(targetScale = 0.82f)) },
                                label = "sendStopMorph",
                            ) { stopping ->
                                StitchCircleIconButton(
                                    icon = if (stopping) Icons.Default.Stop else Icons.Default.ArrowUpward,
                                    contentDescription = if (stopping) "Stop agent" else "Send",
                                    primary = !stopping && canSend,
                                    outlined = !stopping && !canSend,
                                    danger = stopping,
                                    size = 38.dp,
                                    onClick = {
                                        if (stopping) {
                                            vm.stopTeamChat()
                                        } else if (canSend) {
                                            if (composer.trim().equals("/mission", ignoreCase = true)) {
                                                composer = ""
                                                showWorkbenchDialog = true
                                            } else {
                                                vm.sendTeamMessage(composer, if (view?.busy == true) delivery else null)
                                                composer = ""
                                            }
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    // Edit user message dialog (from ... -> Edit)
    if (showWorkbenchDialog) {
        CoworkWorkspaceInspectorDialog(
            state = state,
            vm = vm,
            conversationId = convId,
            members = members,
            initialWidgetId = workbenchInitialWidgetId,
            onDismiss = {
                showWorkbenchDialog = false
                workbenchInitialWidgetId = null
            },
        )
    }

    editingMessage?.let { targetMsg ->
        var editText by remember(targetMsg.id, targetMsg.revision) { mutableStateOf(targetMsg.text) }
        AlertDialog(
            onDismissRequest = { editingMessage = null },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Edit message", color = s.onSurface) },
            text = {
                StitchInputField(
                    value = editText,
                    onValueChange = { editText = it },
                    label = "Message",
                    singleLine = false,
                    minLines = 2,
                    maxLines = 6,
                )
            },
            confirmButton = {
                TextButton(
                    enabled = editText.isNotBlank() && editText.trim() != targetMsg.text.trim(),
                    onClick = {
                        vm.editTeamMessage(targetMsg.id, editText, targetMsg.revision)
                        editingMessage = null
                    },
                ) { Text("Save", color = s.primary) }
            },
            dismissButton = {
                TextButton(onClick = { editingMessage = null }) { Text("Cancel", color = s.onSurfaceVariant) }
            },
        )
    }

    // Confirm delete message dialog (from ... -> Delete)
    deletingMessage?.let { targetMsg ->
        AlertDialog(
            onDismissRequest = { deletingMessage = null },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Delete message?", color = s.onSurface) },
            text = {
                Text(
                    text = "This removes the message from this conversation across mobile and web.",
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        vm.deleteTeamMessage(targetMsg.id)
                        deletingMessage = null
                    },
                ) { Text("Delete", color = s.error) }
            },
            dismissButton = {
                TextButton(onClick = { deletingMessage = null }) { Text("Cancel", color = s.onSurfaceVariant) }
            },
        )
    }

    // Full-view reader dialog (from ... -> Open full view, matching Web Workbench)
    fullViewMessage?.let { targetMsg ->
        AlertDialog(
            onDismissRequest = { fullViewMessage = null },
            containerColor = s.surfaceContainerLowest,
            title = {
                Text(
                    text = if (targetMsg.role == "user") "Your message" else targetMsg.agentName?.ifBlank { "Agent" } ?: "Agent",
                    color = s.onSurface,
                )
            },
            text = {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState()),
                ) {
                    RichChatMessageContent(
                        rawText = targetMsg.text,
                        baseColor = s.onSurface,
                        mentionNames = state.teammates.map { it.name },
                        onSendAction = { prompt ->
                            fullViewMessage = null
                            vm.sendTeamMessage(prompt)
                        },
                        onOpenRun = { runId ->
                            fullViewMessage = null
                            vm.closeConversation()
                            vm.selectTab(MainTab.CODING)
                            vm.openRun(runId)
                        },
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        clipboard.setText(AnnotatedString(targetMsg.text))
                        fullViewMessage = null
                    },
                ) { Text("Copy", color = s.primary) }
            },
            dismissButton = {
                TextButton(onClick = { fullViewMessage = null }) { Text("Close", color = s.onSurfaceVariant) }
            },
        )
    }

    if (showNewThreadDialog) {
        var title by remember { mutableStateOf("") }
        var topic by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showNewThreadDialog = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("New topic thread", color = s.onSurface) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    StitchInputField(
                        value = title,
                        onValueChange = { title = it },
                        label = "Thread name",
                        placeholder = "mobile-fcm",
                        mono = true,
                    )
                    StitchInputField(
                        value = topic,
                        onValueChange = { topic = it },
                        label = "Topic / instructions (optional)",
                        placeholder = "Focus on Android push notifications and deep links",
                        singleLine = false,
                        minLines = 2,
                        maxLines = 4,
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        vm.createThread(title, topic.ifBlank { null })
                        showNewThreadDialog = false
                    },
                    enabled = title.isNotBlank(),
                ) { Text("Create", color = s.primary) }
            },
            dismissButton = { TextButton(onClick = { showNewThreadDialog = false }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    if (showTagFolderDialog) {
        var folderPath by remember { mutableStateOf(state.selectedProjectPath) }
        var folderLabel by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showTagFolderDialog = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Tag folder in chat", color = s.onSurface) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (state.projects.isNotEmpty()) {
                        Text("Workspace projects", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                        state.projects.forEach { proj ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (folderPath == proj.path) s.secondaryContainer else s.surfaceContainerLow)
                                    .clickable {
                                        folderPath = proj.path
                                        folderLabel = proj.name
                                    }
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(Icons.Default.Folder, contentDescription = null, tint = s.primary, modifier = Modifier.size(16.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(proj.name, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                    Text(proj.path, style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                    StitchInputField(
                        value = folderPath,
                        onValueChange = { folderPath = it },
                        label = "Folder path",
                        placeholder = "/workspace/my-project",
                        mono = true,
                    )
                    StitchInputField(
                        value = folderLabel,
                        onValueChange = { folderLabel = it },
                        label = "Label (optional)",
                        placeholder = "Frontend",
                    )
                }
            },
            confirmButton = {
                TextButton(
                    enabled = folderPath.isNotBlank(),
                    onClick = {
                        vm.tagConversationFolder(folderPath, folderLabel)
                        showTagFolderDialog = false
                    },
                ) { Text("Tag folder", color = s.primary) }
            },
            dismissButton = { TextButton(onClick = { showTagFolderDialog = false }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    // Inline real Mailbox connection dialog (launched right from a chat mail Connect card!)
    inlineMailAgentId?.let { mailAgent ->
        var address by remember(mailAgent) { mutableStateOf("") }
        var password by remember(mailAgent) { mutableStateOf("") }
        var imapHost by remember(mailAgent) { mutableStateOf("imap.gmail.com") }
        var imapPort by remember(mailAgent) { mutableStateOf("993") }
        var smtpHost by remember(mailAgent) { mutableStateOf("smtp.gmail.com") }
        var smtpPort by remember(mailAgent) { mutableStateOf("465") }
        var detectNote by remember(mailAgent) { mutableStateOf<String?>(null) }

        AlertDialog(
            onDismissRequest = { inlineMailAgentId = null },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Connect Mailbox", color = s.onSurface) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    StitchInputField(value = address, onValueChange = { address = it }, label = "Email address", placeholder = "you@domain.com")
                    StitchSecondaryButton(
                        text = "Auto-detect mail servers",
                        outlined = true,
                        enabled = address.contains("@"),
                        onClick = {
                            detectNote = "Detecting…"
                            vm.detectMailbox(address) { res ->
                                if (res?.found == true) {
                                    res.imap?.let { imapHost = it.host; imapPort = it.port.toString() }
                                    res.smtp?.let { smtpHost = it.host; smtpPort = it.port.toString() }
                                    detectNote = "Detected servers for ${res.domain ?: address}"
                                } else {
                                    detectNote = "No auto-config found — enter IMAP/SMTP below."
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    detectNote?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant) }
                    StitchInputField(value = password, onValueChange = { password = it }, label = "App Password", visualTransformation = PasswordVisualTransformation())
                    StitchInputField(value = imapHost, onValueChange = { imapHost = it }, label = "IMAP Host", mono = true)
                    StitchInputField(value = smtpHost, onValueChange = { smtpHost = it }, label = "SMTP Host", mono = true)
                }
            },
            confirmButton = {
                TextButton(
                    enabled = address.contains("@") && password.isNotBlank() && imapHost.isNotBlank() && smtpHost.isNotBlank(),
                    onClick = {
                        vm.connectMailbox(
                            agentId = mailAgent,
                            address = address,
                            password = password,
                            imapHost = imapHost,
                            imapPort = imapPort.toIntOrNull() ?: 993,
                            smtpHost = smtpHost,
                            smtpPort = smtpPort.toIntOrNull() ?: 465,
                        )
                        inlineMailAgentId = null
                    },
                ) { Text("Connect", color = s.primary) }
            },
            dismissButton = { TextButton(onClick = { inlineMailAgentId = null }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    // Inline real per-app API Key / Bearer / Basic credential dialog (from service authConfigs)
    inlineApiKeyConnect?.let { (agentId, svc, reqId) ->
        val auth = svc.apiKeyAuthConfig
        val fields = remember(svc.slug) {
            auth?.fields?.takeIf { it.isNotEmpty() }
                ?: listOf(
                    ServiceAuthField(
                        name = "api_key",
                        label = if (auth?.scheme.equals("BEARER_TOKEN", ignoreCase = true)) "Bearer token" else "API key",
                        required = true,
                        secret = true,
                    ),
                )
        }
        val values = remember(svc.slug) { mutableStateMapOf<String, String>() }
        var alias by remember(svc.slug) { mutableStateOf("") }

        AlertDialog(
            onDismissRequest = { inlineApiKeyConnect = null },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Connect ${svc.name.ifBlank { svc.slug }}", color = s.onSurface) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = "Credentials are sent securely over your session and never stored in chat.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                    fields.forEach { f ->
                        StitchInputField(
                            value = values[f.name].orEmpty(),
                            onValueChange = { values[f.name] = it },
                            label = (f.label ?: f.name) + if (f.required) " *" else "",
                            placeholder = f.description.orEmpty(),
                            mono = f.secret,
                            visualTransformation = if (f.secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
                        )
                    }
                    StitchInputField(value = alias, onValueChange = { alias = it }, label = "Connection name (optional)")
                }
            },
            confirmButton = {
                val allReqFilled = fields.filter { it.required }.all { !values[it.name].isNullOrBlank() }
                TextButton(
                    enabled = allReqFilled,
                    onClick = {
                        vm.connectAppService(
                            agentId = agentId,
                            service = svc.slug,
                            requestId = reqId,
                            fields = values.toMap(),
                            authConfigId = auth?.id?.takeIf { it.isNotBlank() },
                            authScheme = auth?.scheme?.takeIf { it.isNotBlank() },
                            alias = alias.trim().takeIf { it.isNotBlank() },
                        )
                        inlineApiKeyConnect = null
                    },
                ) { Text("Connect app", color = s.primary) }
            },
            dismissButton = { TextButton(onClick = { inlineApiKeyConnect = null }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }
}

@Composable
private fun StitchThreadPill(label: String, selected: Boolean, onClick: () -> Unit) {
    val s = LocalStitchPalette.current
    Surface(
        shape = CircleShape,
        color = if (selected) s.primary else s.surfaceContainerLowest.copy(alpha = 0.92f),
        border = androidx.compose.foundation.BorderStroke(1.dp, if (selected) s.primary else s.outlineVariant),
        shadowElevation = 3.dp,
        modifier = Modifier.clickable(onClick = onClick),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
            color = if (selected) s.onPrimary else s.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
        )
    }
}

@Composable
private fun MessageArtifactCards(
    artifacts: List<TeamArtifact>,
    artifactUrlFor: (String) -> String,
    onPreviewArtifact: (TeamArtifact) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (artifacts.isEmpty()) return
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        artifacts.forEach { art ->
            val directUrl = artifactUrlFor(art.id)
            when {
                art.isImage && directUrl.isNotBlank() -> {
                    InlineMediaImageCard(url = directUrl, caption = art.name)
                }
                art.isVideo && directUrl.isNotBlank() -> {
                    InlineMediaVideoCard(url = directUrl, title = art.name)
                }
                else -> {
                    DocumentArtifactCard(art = art, onPreview = { onPreviewArtifact(art) })
                }
            }
        }
    }
}

@Composable
private fun DocumentArtifactCard(
    art: TeamArtifact,
    onPreview: () -> Unit,
) {
    val s = LocalStitchPalette.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(s.surfaceContainerLow)
            .border(1.dp, s.outlineVariant, RoundedCornerShape(12.dp))
            .stitchPressBounce(pressedScale = 0.97f, onClick = onPreview)
            .padding(horizontal = 9.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(
            modifier = Modifier
                .size(28.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(s.primary),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Default.Description, contentDescription = null, tint = s.onPrimary, modifier = Modifier.size(15.dp))
        }
        Text(
            text = art.name,
            style = MaterialTheme.typography.labelMedium,
            color = s.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(
            text = "Preview",
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
            color = s.onSurfaceVariant,
        )
    }
}

@Composable
private fun StitchChatMessageRow(
    msg: TeamMessage,
    teammates: List<Teammate>,
    showAgentAvatar: Boolean,
    isReferenced: Boolean,
    userBubbleColor: Color,
    userBubbleInk: Color,
    attachedArtifacts: List<TeamArtifact>,
    artifactUrlFor: (String) -> String,
    onPreviewArtifact: (TeamArtifact) -> Unit,
    onSendAction: (String) -> Unit,
    onOpenRun: (String) -> Unit,
    onCopyMessage: (String) -> Unit,
    onEditMessage: (TeamMessage) -> Unit,
    onRetryMessage: (TeamMessage) -> Unit,
    onReferenceMessage: (TeamMessage) -> Unit,
    onOpenFullView: (TeamMessage) -> Unit,
    onDeleteMessage: (TeamMessage) -> Unit,
    modifier: Modifier = Modifier,
) {
    val s = LocalStitchPalette.current
    val timeLabel = formatShortTime(msg.ts)
    val mentionNames = remember(teammates) { teammates.map { it.name } }
    var menuOpen by remember(msg.id, msg.revision) { mutableStateOf(false) }

    if (msg.voiceCall != null) {
        VoiceCallCardMessage(msg = msg, modifier = modifier)
        return
    }

    if (msg.role == "system") {
        val cleanSystem = remember(msg.text) { ChatMessageFilter.filterVisibleReply(msg.text) }
        if (cleanSystem.isBlank()) return
        Box(modifier = modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(s.surfaceContainerLow)
                    .border(1.dp, s.outlineVariant, RoundedCornerShape(12.dp))
                    .padding(horizontal = 10.dp, vertical = 4.dp),
            ) {
                MarkdownTextContent(
                    text = cleanSystem.take(220),
                    baseColor = s.onSurfaceVariant,
                    fontSizeSp = 11.5f,
                    lineHeightSp = 15f,
                    onOpenRun = onOpenRun,
                )
            }
        }
        return
    }

    if (msg.role == "user") {
        Column(
            modifier = modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.End,
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Column(
                modifier = Modifier
                    .widthIn(min = 52.dp, max = 280.dp)
                    .clip(RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 4.dp))
                    .background(userBubbleColor)
                    .then(
                        if (isReferenced) Modifier.border(1.5.dp, s.onSurface, RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 4.dp))
                        else Modifier,
                    )
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                RichChatMessageContent(
                    rawText = msg.text,
                    baseColor = userBubbleInk,
                    mentionNames = mentionNames,
                    fillWidth = false,
                )
                if (timeLabel.isNotBlank()) {
                    Text(
                        text = timeLabel,
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, lineHeight = 12.sp),
                        color = userBubbleInk.copy(alpha = 0.76f),
                        modifier = Modifier.align(Alignment.End),
                    )
                }
            }

            if (attachedArtifacts.isNotEmpty()) {
                MessageArtifactCards(
                    artifacts = attachedArtifacts,
                    artifactUrlFor = artifactUrlFor,
                    onPreviewArtifact = onPreviewArtifact,
                    modifier = Modifier
                        .padding(top = 4.dp)
                        .widthIn(max = 320.dp),
                )
            }

            // ... actions row directly BELOW the user bubble (matching Web cwMessageActionsHtml)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.padding(end = 2.dp),
            ) {
                if (msg.status == "failed") {
                    Text(
                        text = "Failed",
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                        color = s.error,
                    )
                } else if (msg.revision > 0) {
                    Text(
                        text = "Edited",
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                        color = s.onSurfaceVariant,
                    )
                }
                if (isReferenced) {
                    Text(
                        text = "Referenced",
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                        color = userBubbleColor,
                    )
                }
                Box {
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .clickable { menuOpen = true }
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            imageVector = Icons.Default.MoreHoriz,
                            contentDescription = "Message actions",
                            tint = s.onSurfaceVariant,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        DropdownMenuItem(
                            text = { Text("Copy") },
                            leadingIcon = { Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp)) },
                            onClick = {
                                menuOpen = false
                                onCopyMessage(msg.text)
                            },
                        )
                        DropdownMenuItem(
                            text = { Text("Edit") },
                            leadingIcon = { Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(16.dp)) },
                            onClick = {
                                menuOpen = false
                                onEditMessage(msg)
                            },
                        )
                        if (msg.status == "failed") {
                            DropdownMenuItem(
                                text = { Text("Retry") },
                                leadingIcon = { Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                onClick = {
                                    menuOpen = false
                                    onRetryMessage(msg)
                                },
                            )
                        }
                        DropdownMenuItem(
                            text = { Text(if (isReferenced) "Remove reference" else "Reference") },
                            leadingIcon = { Icon(Icons.Default.FormatQuote, contentDescription = null, modifier = Modifier.size(16.dp)) },
                            onClick = {
                                menuOpen = false
                                onReferenceMessage(msg)
                            },
                        )
                        DropdownMenuItem(
                            text = { Text("Delete", color = s.error) },
                            leadingIcon = { Icon(Icons.Default.DeleteOutline, contentDescription = null, tint = s.error, modifier = Modifier.size(16.dp)) },
                            onClick = {
                                menuOpen = false
                                onDeleteMessage(msg)
                            },
                        )
                    }
                }
            }
        }
    } else {
        val ag = teammates.firstOrNull { it.name.equals(msg.agentName, ignoreCase = true) }
        Row(
            modifier = modifier.fillMaxWidth(),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(if (showAgentAvatar) 6.dp else 0.dp),
        ) {
            if (showAgentAvatar) {
                StitchCharacterAvatar(
                    label = msg.agentName ?: "AI",
                    accentHex = ag?.avatar?.color,
                    shapeName = ag?.avatar?.shape,
                    imageUrl = ag?.avatar?.imageUrl,
                    size = 26.dp,
                )
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (showAgentAvatar) {
                        Text(
                            text = msg.agentName?.ifBlank { "Agent" } ?: "Agent",
                            style = MaterialTheme.typography.labelMedium,
                            color = s.onSurface,
                        )
                        if (!ag?.tagline.isNullOrBlank()) {
                            Text(
                                text = "• ${ag!!.tagline.take(18)}",
                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                color = s.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false),
                            )
                        }
                        Spacer(Modifier.weight(1f))
                    } else {
                        Text(
                            text = msg.agentName?.ifBlank { "Agent" } ?: "Agent",
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Medium),
                            color = s.onSurfaceVariant,
                        )
                        Spacer(Modifier.weight(1f))
                    }
                    if (timeLabel.isNotBlank()) {
                        Text(
                            text = timeLabel,
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                            color = s.onSurfaceVariant,
                        )
                    }
                }
                val bubbleShape = RoundedCornerShape(
                    topStart = if (showAgentAvatar) 4.dp else 14.dp,
                    topEnd = 18.dp,
                    bottomStart = 18.dp,
                    bottomEnd = 18.dp,
                )
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(bubbleShape)
                        .background(s.surfaceContainerLowest)
                        .border(
                            width = if (isReferenced) 1.5.dp else 1.dp,
                            color = if (isReferenced) userBubbleColor else s.outlineVariant,
                            shape = bubbleShape,
                        )
                        .padding(horizontal = 13.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    RichChatMessageContent(
                        rawText = msg.text,
                        baseColor = s.onSurface,
                        mentionNames = mentionNames,
                        onSendAction = onSendAction,
                        onOpenRun = onOpenRun,
                    )

                    // Inline media (pictures/videos) & document preview cards ONLY for files attached to THIS specific message
                    MessageArtifactCards(
                        artifacts = attachedArtifacts,
                        artifactUrlFor = artifactUrlFor,
                        onPreviewArtifact = onPreviewArtifact,
                    )
                }

                // ... actions row directly BELOW the agent bubble (matching Web cwMessageActionsHtml)
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.padding(start = 2.dp),
                ) {
                    Box {
                        Row(
                            modifier = Modifier
                                .clip(CircleShape)
                                .clickable { menuOpen = true }
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                imageVector = Icons.Default.MoreHoriz,
                                contentDescription = "Message actions",
                                tint = s.onSurfaceVariant,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                            DropdownMenuItem(
                                text = { Text("Copy") },
                                leadingIcon = { Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                onClick = {
                                    menuOpen = false
                                    onCopyMessage(msg.text)
                                },
                            )
                            DropdownMenuItem(
                                text = { Text("Open full view") },
                                leadingIcon = { Icon(Icons.Default.OpenInFull, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                onClick = {
                                    menuOpen = false
                                    onOpenFullView(msg)
                                },
                            )
                            DropdownMenuItem(
                                text = { Text(if (isReferenced) "Remove reference" else "Reference") },
                                leadingIcon = { Icon(Icons.Default.FormatQuote, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                onClick = {
                                    menuOpen = false
                                    onReferenceMessage(msg)
                                },
                            )
                            DropdownMenuItem(
                                text = { Text("Delete", color = s.error) },
                                leadingIcon = { Icon(Icons.Default.DeleteOutline, contentDescription = null, tint = s.error, modifier = Modifier.size(16.dp)) },
                                onClick = {
                                    menuOpen = false
                                    onDeleteMessage(msg)
                                },
                            )
                        }
                    }
                    if (isReferenced) {
                        Text(
                            text = "Referenced",
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                            color = userBubbleColor,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CreateConversationDialog(
    teammates: List<Teammate>,
    existingConversations: List<TeamConversation> = emptyList(),
    onDismiss: () -> Unit,
    onCreate: (List<String>, String?, String?) -> Unit,
) {
    val s = LocalStitchPalette.current
    var title by remember { mutableStateOf("") }
    val selected = remember { mutableStateListOf<String>() }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("New Cowork session", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = "Choose one teammate for a new session, or multiple for a team room.",
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
                StitchInputField(
                    value = title,
                    onValueChange = { title = it },
                    label = "Title (optional)",
                    placeholder = "Launch research or Core Product Team",
                )
                if (teammates.isEmpty()) {
                    Text(
                        text = "No AI teammates yet. Hire a teammate from the roster to start a session.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                } else {
                    teammates.forEach { ag ->
                        val checked = ag.id in selected
                        val existingCount = existingConversations.count {
                            it.kind == "dm" && it.memberIds == listOf(ag.id)
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (checked) s.surfaceContainer else Color.Transparent)
                                .clickable { if (checked) selected.remove(ag.id) else selected.add(ag.id) }
                                .padding(horizontal = 8.dp, vertical = 4.dp),
                        ) {
                            Checkbox(checked = checked, onCheckedChange = { if (it) selected.add(ag.id) else selected.remove(ag.id) })
                            StitchCharacterAvatar(
                                label = ag.name,
                                accentHex = ag.avatar.color,
                                shapeName = ag.avatar.shape,
                                imageUrl = ag.avatar.imageUrl,
                                size = 30.dp,
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(ag.name, color = s.onSurface, style = MaterialTheme.typography.bodyMedium)
                                if (existingCount > 0) {
                                    Text(
                                        text = "$existingCount existing session${if (existingCount == 1) "" else "s"}",
                                        color = s.onSurfaceVariant,
                                        style = MaterialTheme.typography.labelSmall,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    val chief = teammates.firstOrNull { it.id in selected && it.chiefOfStaff }?.id
                    onCreate(selected.toList(), title.ifBlank { null }, chief)
                },
                enabled = selected.isNotEmpty(),
            ) { Text("Create", color = s.primary) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = s.onSurfaceVariant) } },
    )
}

@Composable
private fun SaveTeammateDialog(
    initial: Teammate?,
    refiningPrompt: Boolean,
    onRefinePrompt: (String, (String) -> Unit) -> Unit,
    onDismiss: () -> Unit,
    onSave: (
        id: String?,
        name: String,
        tagline: String,
        description: String,
        prompt: String,
        color: String,
        shape: String,
        allowShell: Boolean,
        allowWrites: Boolean,
        allowConfig: Boolean,
        useHostComputer: Boolean,
        allowComputerSwitch: Boolean,
        delegateOnly: Boolean,
        chief: Boolean,
        pendingAvatarDataUrl: String?,
        removeAvatar: Boolean,
    ) -> Unit,
) {
    val s = LocalStitchPalette.current
    val context = LocalContext.current
    val initialSpec = remember(initial) {
        resolveOfficialCharacter(initial?.avatar?.shape, initial?.avatar?.color, initial?.name.orEmpty())
    }
    val initialColor = remember(initial, initialSpec) {
        resolveCharacterColorHex(initial?.avatar?.shape, initial?.avatar?.color, initial?.name.orEmpty())
    }
    var name by remember { mutableStateOf(initial?.name.orEmpty()) }
    var tagline by remember { mutableStateOf(initial?.tagline.orEmpty()) }
    var description by remember { mutableStateOf(initial?.description.orEmpty()) }
    var prompt by remember { mutableStateOf(initial?.systemPrompt.orEmpty()) }
    var selectedShape by remember { mutableStateOf(initialSpec.shape) }
    var selectedColor by remember { mutableStateOf(initialColor) }
    var customColorPicked by remember(initial) {
        mutableStateOf(
            initial != null && !initialColor.equals(initialSpec.accentHex, ignoreCase = true),
        )
    }
    var pendingAvatarDataUrl by remember(initial) { mutableStateOf<String?>(null) }
    var removeAvatar by remember(initial) { mutableStateOf(false) }
    var allowShell by remember { mutableStateOf(initial?.allowShell ?: false) }
    var allowWrites by remember { mutableStateOf(initial?.allowWrites ?: false) }
    var allowConfig by remember { mutableStateOf(initial?.allowConfig ?: false) }
    var useHostComputer by remember { mutableStateOf(initial?.useHostComputer ?: true) }
    var allowComputerSwitch by remember { mutableStateOf(initial?.allowComputerSwitch ?: true) }
    var delegateOnly by remember { mutableStateOf(initial?.delegateOnly ?: false) }
    var chief by remember { mutableStateOf(initial?.chiefOfStaff ?: false) }

    val selectedSpec = OFFICIAL_AI_CHARACTERS.firstOrNull { it.shape == selectedShape } ?: OFFICIAL_AI_CHARACTERS.first()
    val effectivePreviewImageUrl = if (removeAvatar) null else (pendingAvatarDataUrl ?: initial?.avatar?.imageUrl)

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
                    pendingAvatarDataUrl = "data:$mime;base64,$b64"
                    removeAvatar = false
                }
            }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text(if (initial == null) "New Teammate" else "Edit ${initial.name}", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                // Live Avatar Preview + Custom Photo Upload / Remove controls
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(s.surfaceContainerLow)
                        .border(1.dp, s.outlineVariant, RoundedCornerShape(14.dp))
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    StitchCharacterAvatar(
                        label = name.ifBlank { selectedSpec.displayName },
                        accentHex = selectedColor,
                        shapeName = selectedShape,
                        imageUrl = effectivePreviewImageUrl,
                        size = 56.dp,
                        floating = true,
                    )
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = if (effectivePreviewImageUrl != null) "Custom photo" else selectedSpec.displayName,
                            style = MaterialTheme.typography.titleSmall,
                            color = s.onSurface,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            StitchSecondaryButton(
                                text = if (effectivePreviewImageUrl != null) "Change" else "Upload photo",
                                icon = Icons.Default.PhotoCamera,
                                outlined = true,
                                onClick = { avatarPicker.launch("image/*") },
                            )
                            if (effectivePreviewImageUrl != null) {
                                TextButton(
                                    onClick = {
                                        pendingAvatarDataUrl = null
                                        removeAvatar = true
                                    },
                                ) { Text("Use plush", color = s.onSurfaceVariant, style = MaterialTheme.typography.labelSmall) }
                            }
                        }
                    }
                }

                // 10-color palette swatches matching Web CW_CHARACTER_PALETTE
                Text("Character & chat color", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OFFICIAL_COLOR_PALETTE.forEach { (colorName, hex) ->
                        val active = selectedColor.equals(hex, ignoreCase = true)
                        val swatchColor = parseHexColor(hex)
                        val swatchInk = contrastInkFor(swatchColor)
                        Box(
                            modifier = Modifier
                                .size(30.dp)
                                .clip(CircleShape)
                                .background(swatchColor)
                                .border(
                                    width = if (active) 2.5.dp else 1.dp,
                                    color = if (active) s.onSurface else s.outlineVariant,
                                    shape = CircleShape,
                                )
                                .clickable {
                                    selectedColor = hex
                                    customColorPicked = true
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            if (active) {
                                Icon(
                                    imageVector = Icons.Default.Check,
                                    contentDescription = colorName,
                                    tint = swatchInk,
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                        }
                    }
                }

                Text("AI Character", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OFFICIAL_AI_CHARACTERS.forEach { spec ->
                        val active = spec.shape == selectedShape
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                            modifier = Modifier
                                .clip(RoundedCornerShape(14.dp))
                                .background(if (active) s.surfaceContainer else Color.Transparent)
                                .border(
                                    width = if (active) 1.5.dp else 1.dp,
                                    color = if (active) parseHexColor(selectedColor, s.primary) else s.outlineVariant,
                                    shape = RoundedCornerShape(14.dp),
                                )
                                .clickable {
                                    selectedShape = spec.shape
                                    if (!customColorPicked) selectedColor = spec.accentHex
                                }
                                .padding(horizontal = 8.dp, vertical = 6.dp),
                        ) {
                            StitchCharacterAvatar(
                                label = spec.displayName,
                                accentHex = if (active) selectedColor else spec.accentHex,
                                shapeName = spec.shape,
                                size = 40.dp,
                                floating = active,
                            )
                            Text(
                                text = spec.displayName,
                                style = MaterialTheme.typography.labelSmall,
                                color = if (active) s.onSurface else s.onSurfaceVariant,
                            )
                        }
                    }
                }
                StitchInputField(value = name, onValueChange = { name = it }, label = "Name", placeholder = "Kai")
                StitchInputField(value = tagline, onValueChange = { tagline = it }, label = "Role", placeholder = "Staff Engineer")
                StitchInputField(value = description, onValueChange = { description = it }, label = "Short bio (optional)", placeholder = "Specializes in debugging and deployments")
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("System instructions", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                    TextButton(
                        enabled = prompt.isNotBlank() && !refiningPrompt,
                        onClick = { onRefinePrompt(prompt) { prompt = it } },
                    ) {
                        Text(if (refiningPrompt) "Refining…" else "Refine", color = s.primary)
                    }
                }
                StitchInputField(value = prompt, onValueChange = { prompt = it }, label = "System instructions", singleLine = false, minLines = 3)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("Allow shell", color = s.onSurface)
                    Switch(checked = allowShell, onCheckedChange = { allowShell = it })
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("Allow writes", color = s.onSurface)
                    Switch(checked = allowWrites, onCheckedChange = { allowWrites = it })
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("Allow self-config", color = s.onSurface)
                    Switch(checked = allowConfig, onCheckedChange = { allowConfig = it })
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("Use host local computer", color = s.onSurface)
                    Switch(checked = useHostComputer, onCheckedChange = { useHostComputer = it })
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("Allow computer switching", color = s.onSurface)
                    Switch(checked = allowComputerSwitch, onCheckedChange = { allowComputerSwitch = it })
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("Delegate only", color = s.onSurface)
                    Switch(checked = delegateOnly, onCheckedChange = { delegateOnly = it })
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text("Chief of staff", color = s.onSurface)
                    Switch(checked = chief, onCheckedChange = { chief = it })
                }
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    onSave(
                        initial?.id,
                        name,
                        tagline,
                        description,
                        prompt,
                        selectedColor,
                        selectedSpec.shape,
                        allowShell,
                        allowWrites,
                        allowConfig,
                        useHostComputer,
                        allowComputerSwitch,
                        delegateOnly,
                        chief,
                        pendingAvatarDataUrl,
                        removeAvatar,
                    )
                },
                enabled = name.isNotBlank() && prompt.isNotBlank(),
            ) { Text("Save", color = s.primary) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = s.onSurfaceVariant) } },
    )
}

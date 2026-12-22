package dev.agentgitu.mobile.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.agentgitu.mobile.data.model.*
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.AppUiState
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel
import dev.agentgitu.mobile.ui.viewmodel.MainTab
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.distinctUntilChanged

/**
 * Coding Chat modeled directly after Cowork Chat:
 * Full-bleed scrolling conversational stream with FLOATING official AI character,
 * FLOATING frosted workspace pill & circular action buttons, collapsible reasoning
 * & tool activity pills, inline approval/plan/question gates, and FLOATING bottom composer.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AgentScreen(
    state: AppUiState,
    vm: GituAppViewModel,
) {
    val s = LocalStitchPalette.current
    val clipboard = LocalClipboardManager.current
    val voiceState by vm.voiceState.collectAsStateWithLifecycle()
    var sidebarOpen by remember { mutableStateOf(false) }
    var codingMode by remember { mutableStateOf("agent") } // "agent" | "chat"
    var effort by remember { mutableStateOf("high") }
    var composer by remember { mutableStateOf("") }
    var showReasoning by remember { mutableStateOf(false) }
    var showCheckpoints by remember { mutableStateOf(false) }
    var showCreateProjectDialog by remember { mutableStateOf(false) }
    var showTagFolderDialog by remember { mutableStateOf(false) }
    var showRunFoldersDialog by remember { mutableStateOf(false) }
    var projectToDelete by remember { mutableStateOf<Project?>(null) }
    var runToDelete by remember { mutableStateOf<Run?>(null) }
    var showModelPicker by remember { mutableStateOf(false) }
    var fullViewBubbleText by remember { mutableStateOf<Pair<String, String>?>(null) }

    // Isolate sessions & active run strictly to the currently selected project!
    val projectRuns = remember(state.runs, state.selectedProjectPath) {
        state.runs.filter { vm.isRunForProject(it, state.selectedProjectPath) }
    }
    val activeRun = state.activeRun?.takeIf { vm.isRunForProject(it, state.selectedProjectPath) }
    val selectedProject = state.projects.firstOrNull { it.path == state.selectedProjectPath }
    val codingTeammate = remember(state.teammates) {
        state.teammates.firstOrNull {
            it.name.equals("Forge", ignoreCase = true) ||
                it.tagline.contains("cod", ignoreCase = true) ||
                it.tagline.contains("eng", ignoreCase = true)
        }
    }
    val coderName = codingTeammate?.name ?: "Forge"
    val coderShape = codingTeammate?.avatar?.shape ?: "dot-hexa"
    val coderColor = codingTeammate?.avatar?.color ?: "#3fd68f"
    val coderImageUrl = codingTeammate?.avatar?.imageUrl

    // One chronological inline timeline, exactly like the web coding page:
    // streamed replies, grouped tool cards, narration, evidence and refusals.
    val parsedTimeline = remember(activeRun, state.activeRunEvents, state.activeRunFrames) {
        buildCodingTimeline(
            activeRun,
            if (activeRun == null) emptyList() else state.activeRunEvents,
            if (activeRun == null) emptyList() else state.activeRunFrames,
        )
    }
    val reasoningText = parsedTimeline.reasoning

    // The web-style Coding home opens whenever no session is selected.
    if (state.selectedRunId == null) {
        CodingLandingPage(
            state = state,
            vm = vm,
            coderName = coderName,
            coderShape = coderShape,
            coderColor = coderColor,
            coderImageUrl = coderImageUrl,
            codingMode = codingMode,
            onModeChange = { codingMode = it },
            effort = effort,
            onEffortChange = { effort = nextEffort(it) },
            composer = composer,
            onComposerChange = { composer = it },
            onOpenProjects = { showCreateProjectDialog = true },
            onOpenModelPicker = {
                vm.refreshModels()
                showModelPicker = true
            },
        )
        if (showCreateProjectDialog) {
            CodingProjectPickerDialog(
                projects = state.projects,
                selectedProjectPath = state.selectedProjectPath,
                browseState = state.browseState,
                browseLoading = state.browseLoading,
                onBrowse = { vm.loadBrowseDirectory(it) },
                onSelectProject = { vm.selectProject(it) },
                onRegisterLocalFolder = { path, name -> vm.registerLocalProjectFolder(path, name) },
                onCreateCloudFolder = { name -> vm.createProject(name) },
                onDismiss = { showCreateProjectDialog = false },
            )
        }
        if (showModelPicker) {
            ModelPickerDialog(
                title = "Switch AI Model",
                catalog = state.modelsCatalog,
                currentProvider = state.modelsCatalog.effectiveProvider,
                currentModel = state.modelsCatalog.effectiveModel,
                onRefresh = { vm.refreshModels(forceRefresh = true) },
                onSelect = { provider, model -> vm.selectWorkspaceModel(provider, model) },
                onDismiss = { showModelPicker = false },
            )
        }
        return
    }

    val listState = rememberLazyListState()
    var autoFollow by remember(activeRun?.runId) { mutableStateOf(true) }
    val draggingList by listState.interactionSource.collectIsDraggedAsState()
    LaunchedEffect(listState) {
        snapshotFlow {
            Triple(listState.isScrollInProgress, !listState.canScrollForward, draggingList)
        }
            .distinctUntilChanged()
            .collect { (scrolling, atEnd, userDragging) ->
                // Follow the live stream while the user is at the end. If they drag
                // up to read earlier steps, never pull them back until they return.
                if (atEnd) {
                    autoFollow = true
                } else if (scrolling && userDragging) {
                    autoFollow = false
                }
            }
    }
    val streamSignature = remember(parsedTimeline, reasoningText) {
        val agentChars = parsedTimeline.items.filterIsInstance<CodingTimelineItem.Agent>().sumOf { it.text.length }
        val outputChars = parsedTimeline.items.filterIsInstance<CodingTimelineItem.Tools>()
            .sumOf { group -> group.rows.sumOf { row -> row.output.length + row.diff.size + row.linesAdded + row.linesRemoved } }
        listOf(
            parsedTimeline.items.size,
            agentChars,
            outputChars,
            reasoningText.length,
            parsedTimeline.workingText.orEmpty().length,
            activeRun?.status?.length ?: 0,
        )
    }
    LaunchedEffect(activeRun?.runId, streamSignature, autoFollow) {
        if (activeRun == null || !autoFollow) return@LaunchedEffect
        val lastIdx = listState.layoutInfo.totalItemsCount - 1
        if (lastIdx >= 0 && parsedTimeline.items.isNotEmpty()) {
            val firstVisible = listState.layoutInfo.visibleItemsInfo.firstOrNull()?.index ?: 0
            if (lastIdx - firstVisible > 12) listState.scrollToItem(lastIdx) else listState.animateScrollToItem(lastIdx)
        }
    }
    val statusPulse = rememberInfiniteTransition(label = "codingStatusPulse")
    val workingDotAlpha by statusPulse.animateFloat(
        initialValue = 0.35f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(750, easing = LinearEasing), RepeatMode.Reverse),
        label = "workingDotAlpha",
    )

    val pullState = rememberPullToRefreshState()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface),
    ) {
        // 1. FULL-BLEED SCROLLABLE CODING CHAT STREAM WITH PULL-TO-REFRESH
        PullToRefreshBox(
            isRefreshing = state.isRefreshing,
            onRefresh = { vm.pullRefreshCoding() },
            state = pullState,
            indicator = {
                PullToRefreshDefaults.Indicator(
                    state = pullState,
                    isRefreshing = state.isRefreshing,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 122.dp),
                )
            },
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(
                    top = 130.dp,
                    bottom = 108.dp,
                    start = 12.dp,
                    end = 12.dp,
                ),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (state.offlineMode) {
                    item(key = "offline_banner") {
                        StitchBanner("Offline — showing cached coding session.", isError = true)
                    }
                }

                if (activeRun == null) {
                    // Clean Cowork-style full-width welcome bubble (no side avatar — floating avatar is centered above)
                    item(key = "welcome_chat") {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .animateItem(),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(coderName, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                Text(
                                    text = "• ${if (codingMode == "chat") "Chat" else "Coding Agent"}",
                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                    color = s.onSurfaceVariant,
                                )
                            }
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(topStart = 6.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp))
                                    .background(s.surfaceContainerLowest)
                                    .border(1.dp, s.outlineVariant, RoundedCornerShape(topStart = 6.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp))
                                    .padding(horizontal = 13.dp, vertical = 10.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(
                                    text = "Ready in ${selectedProject?.name ?: "your workspace"}. Tell me what to build, debug, or inspect — I'll handle edits, diffs, browser checks, and checkpoints right here.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = s.onSurface,
                                )
                            }
                        }
                    }
                } else {
                    // One chronological inline timeline (web parity): streamed
                    // replies, grouped tool cards, narration, evidence, refusals.
                    items(parsedTimeline.items, key = { it.key }) { item ->
                        when (item) {
                            is CodingTimelineItem.Hidden -> Unit

                            is CodingTimelineItem.Tools -> Box(Modifier.fillMaxWidth().animateItem()) { CodingToolGroupRow(item) }

                            is CodingTimelineItem.Meta -> Box(Modifier.fillMaxWidth().animateItem()) { CodingMetaRow(item) }

                            is CodingTimelineItem.Evidence -> Box(Modifier.fillMaxWidth().animateItem()) { CodingEvidenceRow(item) }

                            is CodingTimelineItem.Policy -> Box(Modifier.fillMaxWidth().animateItem()) { CodingPolicyRow(item) }

                            is CodingTimelineItem.Intake -> Box(Modifier.fillMaxWidth().animateItem()) { CodingIntakeRow(item) }

                            is CodingTimelineItem.Agent -> Box(Modifier.fillMaxWidth().animateItem()) { CodingAgentRow(
                                item = item,
                                coderName = coderName,
                                modelLabel = activeRun.model?.substringAfterLast('/')?.take(14),
                                onQuote = { snippet ->
                                    val cut = snippet.trim().take(120)
                                    composer = if (composer.isBlank()) "> $cut\n\n" else "$composer\n> $cut\n"
                                },
                                onOpenFullView = { fullViewBubbleText = coderName to it },
                                onSendAction = { prompt ->
                                    if (activeRun.isRunning) {
                                        vm.sendRunMessage(activeRun.runId, prompt)
                                    } else {
                                        vm.startRun(
                                            goal = prompt,
                                            mode = codingMode,
                                            provider = state.modelsCatalog.effectiveProvider,
                                            model = state.modelsCatalog.effectiveModel,
                                            effort = effort,
                                        )
                                    }
                                },
                                onOpenRun = { runId -> vm.openRun(runId) },
                                onCopy = { clipboard.setText(AnnotatedString(it)) },
                            ) }

                            is CodingTimelineItem.User -> {
                                var menuOpen by remember(item.key) { mutableStateOf(false) }
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .animateItem(),
                                    horizontalAlignment = Alignment.End,
                                    verticalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    Column(
                                        modifier = Modifier
                                            .widthIn(min = 52.dp, max = 280.dp)
                                            .clip(RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 4.dp))
                                            .background(s.primary)
                                            .padding(horizontal = 12.dp, vertical = 8.dp),
                                        verticalArrangement = Arrangement.spacedBy(2.dp),
                                    ) {
                                        RichChatMessageContent(
                                            rawText = item.text,
                                            baseColor = s.onPrimary,
                                            fillWidth = false,
                                        )
                                        if (item.time.isNotBlank()) {
                                            Text(
                                                text = item.time,
                                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, lineHeight = 12.sp),
                                                color = s.onPrimary.copy(alpha = 0.72f),
                                                modifier = Modifier.align(Alignment.End),
                                            )
                                        }
                                    }
                                    // ... action menu BELOW user bubble
                                    Box {
                                        Row(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .clickable { menuOpen = true }
                                                .padding(horizontal = 6.dp, vertical = 2.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(4.dp),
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
                                                    clipboard.setText(AnnotatedString(item.text))
                                                },
                                            )
                                            DropdownMenuItem(
                                                text = { Text("Quote in composer") },
                                                leadingIcon = { Icon(Icons.Default.FormatQuote, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                                onClick = {
                                                    menuOpen = false
                                                    val snippet = item.text.trim().take(120)
                                                    composer = if (composer.isBlank()) "> $snippet\n\n" else "$composer\n> $snippet\n"
                                                },
                                            )
                                        }
                                    }
                                }
                            }

                            is CodingTimelineItem.Report -> {
                                var menuOpen by remember(item.key) { mutableStateOf(false) }
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .animateItem(),
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                                    ) {
                                        Text(coderName, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                        val badgeLabel = item.badge ?: activeRun.model?.substringAfterLast('/')?.take(14)
                                        if (!badgeLabel.isNullOrBlank()) {
                                            Text(
                                                text = "• $badgeLabel",
                                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                                color = if (item.badge == "Verified" || item.status == "complete") s.success else s.onSurfaceVariant,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                        }
                                        Spacer(Modifier.weight(1f))
                                        activeRun.usage?.costUsd?.takeIf { item.badge == "Verified" || item.status == "complete" }?.let { c ->
                                            Text("$${"%.2f".format(c)}", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.onSurfaceVariant)
                                        }
                                    }

                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(topStart = 6.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp))
                                            .background(s.surfaceContainerLowest)
                                            .border(1.dp, s.outlineVariant, RoundedCornerShape(topStart = 6.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp))
                                            .padding(horizontal = 13.dp, vertical = 10.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        RichChatMessageContent(
                                            rawText = item.text,
                                            baseColor = s.onSurface,
                                            onSendAction = { prompt ->
                                                if (activeRun.isRunning) {
                                                    vm.sendRunMessage(activeRun.runId, prompt)
                                                } else {
                                                    vm.startRun(
                                                        goal = prompt,
                                                        mode = codingMode,
                                                        provider = state.modelsCatalog.effectiveProvider,
                                                        model = state.modelsCatalog.effectiveModel,
                                                        effort = effort,
                                                    )
                                                }
                                            },
                                            onOpenRun = { runId -> vm.openRun(runId) },
                                        )

                                        if (item.filesChanged.isNotEmpty()) {
                                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                                Text(
                                                    text = "Changed files (${item.filesChanged.size})",
                                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                                    color = s.onSurfaceVariant,
                                                )
                                                item.filesChanged.take(8).forEach { filePath ->
                                                    Row(
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .clip(RoundedCornerShape(10.dp))
                                                            .background(s.surfaceContainerLow)
                                                            .border(1.dp, s.outlineVariant, RoundedCornerShape(10.dp))
                                                            .clickable { vm.openFilesExplorer() }
                                                            .padding(horizontal = 8.dp, vertical = 6.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                    ) {
                                                        Icon(Icons.Default.Description, contentDescription = null, tint = s.primary, modifier = Modifier.size(13.dp))
                                                        Text(
                                                            text = filePath,
                                                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 11.sp),
                                                            color = s.onSurface,
                                                            maxLines = 1,
                                                            overflow = TextOverflow.Ellipsis,
                                                            modifier = Modifier.weight(1f),
                                                        )
                                                    }
                                                }
                                            }
                                        }

                                        if (item.verification.isNotEmpty()) {
                                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                                Text("Verification", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp), color = s.onSurfaceVariant)
                                                item.verification.take(5).forEach { check ->
                                                    Row(
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                                                    ) {
                                                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = s.success, modifier = Modifier.size(13.dp))
                                                        Text(check, style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp), color = s.onSurface)
                                                    }
                                                }
                                            }
                                        }

                                        if (item.blockers.isNotEmpty()) {
                                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                                Text("Blockers", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp), color = s.error)
                                                item.blockers.forEach { blocker ->
                                                    Text("• $blocker", style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp), color = s.onErrorContainer)
                                                }
                                            }
                                        }

                                        if (item.files.isNotEmpty()) {
                                            item.files.forEach { rf ->
                                                Row(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .clip(RoundedCornerShape(12.dp))
                                                        .background(s.surfaceContainerLow)
                                                        .border(1.dp, s.outlineVariant, RoundedCornerShape(12.dp))
                                                        .clickable { vm.openFilesExplorer() }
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
                                                        text = rf.name,
                                                        style = MaterialTheme.typography.labelMedium,
                                                        color = s.onSurface,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis,
                                                        modifier = Modifier.weight(1f),
                                                    )
                                                    Text("Files", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp), color = s.onSurfaceVariant)
                                                }
                                            }
                                        }
                                    }

                                    // ... action menu BELOW agent bubble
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
                                                    clipboard.setText(AnnotatedString(item.text))
                                                },
                                            )
                                            DropdownMenuItem(
                                                text = { Text("Open full view") },
                                                leadingIcon = { Icon(Icons.Default.OpenInFull, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                                onClick = {
                                                    menuOpen = false
                                                    fullViewBubbleText = coderName to item.text
                                                },
                                            )
                                            DropdownMenuItem(
                                                text = { Text("Quote in composer") },
                                                leadingIcon = { Icon(Icons.Default.FormatQuote, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                                onClick = {
                                                    menuOpen = false
                                                    val snippet = item.text.trim().take(120)
                                                    composer = if (composer.isBlank()) "> $snippet\n\n" else "$composer\n> $snippet\n"
                                                },
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Reasoning & checkpoint pills. Tool activity is inline in the
                    // timeline above (web parity), so there is no steps dump here.
                    if (reasoningText.isNotBlank() || state.activeCheckpoints.isNotEmpty() || activeRun.status == "completed") {
                        item(key = "activity_pills") {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    if (reasoningText.isNotBlank()) {
                                        Row(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(s.surfaceContainerLow)
                                                .border(1.dp, s.outlineVariant, CircleShape)
                                                .stitchPressBounce(pressedScale = 0.94f) { showReasoning = !showReasoning }
                                                .padding(horizontal = 12.dp, vertical = 6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        ) {
                                            Icon(Icons.Default.Psychology, contentDescription = null, tint = s.primary, modifier = Modifier.size(14.dp))
                                            Text("Reasoned • ${reasoningText.length} chars", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                            Icon(
                                                if (showReasoning) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                                contentDescription = null,
                                                tint = s.onSurfaceVariant,
                                                modifier = Modifier.size(14.dp),
                                            )
                                        }
                                    }

                                    if (state.activeCheckpoints.isNotEmpty() || activeRun.status == "completed") {
                                        Row(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(s.surfaceContainerLow)
                                                .border(1.dp, s.outlineVariant, CircleShape)
                                                .stitchPressBounce(pressedScale = 0.94f) {
                                                    vm.loadCheckpoints(activeRun.runId)
                                                    showCheckpoints = true
                                                }
                                                .padding(horizontal = 12.dp, vertical = 6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        ) {
                                            Icon(Icons.Default.History, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(14.dp))
                                            Text("Checkpoints (${state.activeCheckpoints.size})", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                        }
                                    }
                                }

                                if (showReasoning && reasoningText.isNotBlank()) {
                                    StitchCard(modifier = Modifier.fillMaxWidth(), containerColor = s.surfaceContainerLow) {
                                        Text(
                                            text = reasoningText,
                                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                                            color = s.onSurfaceVariant,
                                            modifier = Modifier.padding(12.dp),
                                        )
                                    }
                                }

                            }
                        }
                    }

                    // Inline Pending Approvals (swipe right = Allow, swipe left = Deny; disappears immediately once settled)
                    val openApprovals = activeRun.pendingApprovals.filter { it.id !in state.settledCodingGateIds }
                    if (openApprovals.isNotEmpty()) {
                        items(openApprovals, key = { "appr_${it.id}" }) { approval ->
                            val pres = remember(approval) {
                                cardActionPresentation(approval.tool, approval.why, approval.summary)
                            }
                            var showTechnical by remember(approval.id) { mutableStateOf(false) }
                            val rawTechnical = remember(approval) {
                                listOfNotNull(
                                    approval.tool.takeIf { it.isNotBlank() }?.let { "Tool: $it" },
                                    approval.summary.takeIf { it.isNotBlank() },
                                ).joinToString("\n")
                            }
                            SwipeableRequestCard(
                                acceptLabel = "Allow",
                                deleteLabel = "Deny",
                                onAccept = {
                                    vm.resolveApproval(approval.id, true)
                                    true
                                },
                                onDelete = {
                                    vm.resolveApproval(approval.id, false)
                                    true
                                },
                                modifier = Modifier.animateItem(),
                            ) {
                                StitchCard(modifier = Modifier.fillMaxWidth(), containerColor = s.surfaceContainerLow) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = s.tertiary, modifier = Modifier.size(16.dp))
                                                Text("Approval", style = MaterialTheme.typography.labelMedium, color = s.tertiary)
                                            }
                                            StitchBadge(text = "Swipe to decide", tone = BadgeTone.WARNING)
                                        }
                                        Text(pres.title, style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                                        if (pres.detail.isNotBlank()) {
                                            Text(pres.detail, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                                        }
                                        if (rawTechnical.isNotBlank()) {
                                            Row(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .clickable { showTechnical = !showTechnical }
                                                    .padding(vertical = 2.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                            ) {
                                                Icon(
                                                    if (showTechnical) Icons.Default.ExpandLess else Icons.Default.ChevronRight,
                                                    contentDescription = null,
                                                    tint = s.onSurfaceVariant,
                                                    modifier = Modifier.size(15.dp),
                                                )
                                                Text("Technical details", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                            }
                                            if (showTechnical) {
                                                Text(
                                                    text = rawTechnical,
                                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 11.sp),
                                                    color = s.onSurfaceVariant,
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .clip(RoundedCornerShape(10.dp))
                                                        .background(s.surfaceContainer)
                                                        .padding(10.dp),
                                                )
                                            }
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            StitchPrimaryButton(text = "Allow", onClick = { vm.resolveApproval(approval.id, true) }, modifier = Modifier.weight(1f))
                                            StitchSecondaryButton(text = "Deny", onClick = { vm.resolveApproval(approval.id, false) }, danger = true, modifier = Modifier.weight(1f))
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Inline Pending Plan Review (swipe right = Approve, swipe left = Revise; disappears once settled)
                    activeRun.pendingPlanReview?.takeIf { it.id !in state.settledCodingGateIds }?.let { review ->
                        item(key = "plan_${review.id}") {
                            var note by remember { mutableStateOf("") }
                            SwipeableRequestCard(
                                acceptLabel = "Approve",
                                deleteLabel = "Revise",
                                onAccept = {
                                    vm.resolvePlanReview(review.id, true, note)
                                    true
                                },
                                onDelete = {
                                    vm.resolvePlanReview(review.id, false, note)
                                    true
                                },
                                modifier = Modifier.animateItem(),
                            ) {
                                StitchCard(modifier = Modifier.fillMaxWidth(), containerColor = s.surfaceContainerLow) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Text("Plan review", style = MaterialTheme.typography.titleMedium, color = s.onSurface)
                                            StitchBadge(text = "Needs plan review", tone = BadgeTone.WARNING)
                                        }
                                        review.criteria.forEach { Text("• $it", style = MaterialTheme.typography.bodySmall, color = s.onSurface) }
                                        review.steps.forEachIndexed { idx, step ->
                                            Text("${idx + 1}. ${step.description}", style = MaterialTheme.typography.bodySmall, color = s.onSurface)
                                        }
                                        StitchInputField(value = note, onValueChange = { note = it }, label = "Review note (optional)", placeholder = "Optional feedback")
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            StitchPrimaryButton(text = "Approve plan", onClick = { vm.resolvePlanReview(review.id, true, note) }, modifier = Modifier.weight(1f))
                                            StitchSecondaryButton(text = "Revise", onClick = { vm.resolvePlanReview(review.id, false, note) }, outlined = true, modifier = Modifier.weight(1f))
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Inline Pending Clarification Questions (disappears once answered)
                    activeRun.pendingQuestions?.takeIf { it.id !in state.settledCodingGateIds }?.let { pq ->
                        item(key = "q_${pq.id}") {
                            var selectedOpt by remember(pq.id) { mutableStateOf("") }
                            var ans by remember(pq.id) { mutableStateOf("") }
                            val hasOptions = pq.questions.any { it.options.isNotEmpty() }
                            var customOpen by remember(pq.id) { mutableStateOf(!hasOptions) }
                            StitchCard(modifier = Modifier.fillMaxWidth().animateItem(), containerColor = s.surfaceContainerLow) {
                                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Icon(Icons.Default.HelpOutline, contentDescription = null, tint = s.primary, modifier = Modifier.size(16.dp))
                                            Text("Question", style = MaterialTheme.typography.labelMedium, color = s.primary)
                                        }
                                        StitchBadge(text = "Needs your answer", tone = BadgeTone.PRIMARY)
                                    }
                                    pq.questions.forEach { q ->
                                        val (cleanQ, _) = remember(q.question) { cardQuestionDetail(q.question) }
                                        Text(cleanQ.ifBlank { q.question }, style = MaterialTheme.typography.bodyMedium, color = s.onSurface)
                                        if (q.options.isNotEmpty()) {
                                            @OptIn(ExperimentalLayoutApi::class)
                                            FlowRow(
                                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                verticalArrangement = Arrangement.spacedBy(8.dp),
                                            ) {
                                                q.options.forEach { opt ->
                                                    val isSel = selectedOpt == opt
                                                    Surface(
                                                        shape = RoundedCornerShape(10.dp),
                                                        color = if (isSel) s.primary.copy(alpha = 0.14f) else s.surfaceContainerLowest,
                                                        border = BorderStroke(1.dp, if (isSel) s.primary else s.outlineVariant),
                                                        modifier = Modifier.stitchPressBounce(pressedScale = 0.95f) {
                                                            selectedOpt = if (isSel) "" else opt
                                                        },
                                                    ) {
                                                        Row(
                                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                                                            verticalAlignment = Alignment.CenterVertically,
                                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                        ) {
                                                            if (isSel) {
                                                                Icon(Icons.Default.Check, contentDescription = null, tint = s.primary, modifier = Modifier.size(14.dp))
                                                            }
                                                            Text(opt, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                                        }
                                                    }
                                                }
                                                Surface(
                                                    shape = RoundedCornerShape(10.dp),
                                                    color = if (customOpen) s.primary.copy(alpha = 0.10f) else Color.Transparent,
                                                    border = BorderStroke(1.dp, if (customOpen) s.primary else s.outlineVariant),
                                                    modifier = Modifier.stitchPressBounce(pressedScale = 0.95f) { customOpen = !customOpen },
                                                ) {
                                                    Text(
                                                        text = "Custom answer",
                                                        style = MaterialTheme.typography.labelMedium,
                                                        color = if (customOpen) s.onSurface else s.onSurfaceVariant,
                                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                                                    )
                                                }
                                            }
                                        }
                                    }
                                    if (customOpen || !hasOptions) {
                                        StitchInputField(
                                            value = ans,
                                            onValueChange = { ans = it },
                                            label = if (hasOptions) "Custom answer" else "Your answer",
                                            placeholder = "Write your answer…",
                                            singleLine = false,
                                            maxLines = 4,
                                        )
                                    }
                                    val finalAnswer = buildString {
                                        if (selectedOpt.isNotBlank()) append(selectedOpt.trim())
                                        if (ans.isNotBlank()) {
                                            if (isNotEmpty()) append("\n")
                                            append(ans.trim())
                                        }
                                    }
                                    StitchPrimaryButton(
                                        text = "Send answer",
                                        onClick = { vm.submitAnswer(pq.id, finalAnswer) },
                                        enabled = finalAnswer.isNotBlank(),
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                            }
                        }
                    }

                    // Inline Pending Connection Card (exact parity with Web ui-connections.ts -> POST /api/runs/:id/connection)
                    activeRun.pendingConnection?.let { pc ->
                        item(key = "conn_${pc.id}") {
                            val req = pc.requirement
                            val setup = req?.setup
                            val isReauth = req?.requestType == "reauth" || !req?.existingConnectionId.isNullOrBlank()
                            var label by remember(pc.id) { mutableStateOf(setup?.label ?: req?.label?.ifBlank { req.providerHint } ?: "Service Connection") }
                            var provider by remember(pc.id) { mutableStateOf(req?.providerHint.orEmpty()) }
                            var baseUrl by remember(pc.id) { mutableStateOf(setup?.baseUrl ?: req?.baseUrl.orEmpty()) }
                            var docsUrl by remember(pc.id) { mutableStateOf(setup?.documentationUrl ?: req?.documentationUrl.orEmpty()) }
                            var validationPath by remember(pc.id) { mutableStateOf(setup?.validationPath ?: req?.validationPath ?: "/") }
                            var token by remember(pc.id) { mutableStateOf("") }
                            var showKey by remember(pc.id) { mutableStateOf(false) }
                            var showSettings by remember(pc.id) { mutableStateOf(baseUrl.isBlank()) }

                            StitchCard(modifier = Modifier.fillMaxWidth().animateItem(), containerColor = s.surfaceContainerLow) {
                                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        AppServiceLogo(
                                            serviceSlug = provider.ifBlank { label },
                                            baseUrl = baseUrl,
                                            fallbackLabel = label,
                                            servicesCatalog = state.connectedApps.services,
                                            size = 36.dp,
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = if (isReauth) "Update access to $label" else "Connect $label to continue",
                                                style = MaterialTheme.typography.titleSmall,
                                                color = s.onSurface,
                                            )
                                            Text(
                                                text = "Secure connection for this task",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = s.onSurfaceVariant,
                                            )
                                        }
                                    }
                                    val desc = req?.description?.takeIf { it.isNotBlank() } ?: req?.reason.orEmpty()
                                    if (desc.isNotBlank()) {
                                        Text(desc, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                                    }
                                    if (!req?.requiredFor.isNullOrBlank()) {
                                        Text("Needed for: ${req!!.requiredFor}", style = MaterialTheme.typography.labelSmall, color = s.primary)
                                    }
                                    StitchInputField(
                                        value = token,
                                        onValueChange = { token = it },
                                        label = "API key or access token",
                                        placeholder = "Paste your key here",
                                        mono = true,
                                        visualTransformation = if (showKey) androidx.compose.ui.text.input.VisualTransformation.None else androidx.compose.ui.text.input.PasswordVisualTransformation(),
                                        trailingIcon = {
                                            IconButton(onClick = { showKey = !showKey }) {
                                                Icon(
                                                    imageVector = if (showKey) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                                    contentDescription = if (showKey) "Hide key" else "Show key",
                                                    tint = s.onSurfaceVariant,
                                                )
                                            }
                                        },
                                    )
                                    Text(
                                        text = "Saved securely on this device. Never sent to the model or task history.",
                                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                        color = s.onSurfaceVariant,
                                    )
                                    Row(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(8.dp))
                                            .clickable { showSettings = !showSettings }
                                            .padding(vertical = 2.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        Icon(
                                            if (showSettings) Icons.Default.ExpandLess else Icons.Default.ChevronRight,
                                            contentDescription = null,
                                            tint = s.onSurfaceVariant,
                                            modifier = Modifier.size(16.dp),
                                        )
                                        Text("Review connection settings", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                    }
                                    if (showSettings) {
                                        StitchInputField(value = label, onValueChange = { label = it }, label = "Connection name")
                                        StitchInputField(value = provider, onValueChange = { provider = it }, label = "Provider", mono = true)
                                        StitchInputField(value = baseUrl, onValueChange = { baseUrl = it }, label = "API address", placeholder = "https://api.example.com", mono = true)
                                        StitchInputField(value = docsUrl, onValueChange = { docsUrl = it }, label = "API documentation (optional)", mono = true)
                                        StitchInputField(value = validationPath, onValueChange = { validationPath = it }, label = "Connection test path", mono = true)
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        StitchPrimaryButton(
                                            text = if (isReauth) "Save key & continue" else "Connect & continue",
                                            enabled = token.isNotBlank() && (isReauth || baseUrl.startsWith("http")),
                                            onClick = {
                                                vm.submitRunConnection(
                                                    runId = activeRun.runId,
                                                    label = label,
                                                    provider = provider.ifBlank { "custom" },
                                                    baseUrl = baseUrl,
                                                    documentationUrl = docsUrl.takeIf { it.isNotBlank() },
                                                    validationPath = validationPath.ifBlank { "/" },
                                                    capabilities = req?.capabilities.orEmpty(),
                                                    token = token,
                                                    existingConnectionId = req?.existingConnectionId,
                                                )
                                                token = ""
                                            },
                                            modifier = Modifier.weight(1f),
                                        )
                                        StitchSecondaryButton(
                                            text = "Connections",
                                            outlined = true,
                                            onClick = { vm.openConnections() },
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // Live Working Indicator (rich animated clay character + active tool/app scanner)
                    if (activeRun.isRunning) {
                        item(key = "working_row") {
                            val groups = parsedTimeline.items.filterIsInstance<CodingTimelineItem.Tools>()
                            val liveTool = groups.lastOrNull()?.rows?.lastOrNull { it.status == CodingToolStatus.RUNNING }
                                ?: groups.lastOrNull()?.rows?.lastOrNull()
                            val inferredProgress = remember(liveTool, parsedTimeline.workingText, activeRun.project, selectedProject?.name) {
                                TeamProgress(
                                    agentName = coderName,
                                    text = parsedTimeline.workingText
                                        ?: liveTool?.summary
                                        ?: "Working in ${activeRun.project ?: selectedProject?.name ?: "workspace"}…",
                                    detail = liveTool?.reason?.takeIf { it.isNotBlank() }
                                        ?: liveTool?.summary?.take(100).orEmpty(),
                                    tool = when (liveTool?.kind) {
                                        "shell" -> "run_command"
                                        "edit" -> "apply_edit"
                                        "read" -> "read_file"
                                        "browser", "web" -> "browse"
                                        else -> "gitu_task"
                                    },
                                    phase = "working",
                                )
                            }
                            RichWorkingIndicator(
                                agentName = coderName,
                                accentHex = coderColor,
                                shapeName = coderShape,
                                imageUrl = coderImageUrl,
                                progress = inferredProgress,
                            )
                        }
                    }

                    // Error banner if run failed
                    activeRun.error?.takeIf { it.isNotBlank() }?.let { err ->
                        item(key = "run_error") {
                            StitchBanner(text = err, isError = true)
                        }
                    }
                }
            }
        }

        // Full-view message reader dialog (from ... -> Open full view)
        fullViewBubbleText?.let { (author, body) ->
            AlertDialog(
                onDismissRequest = { fullViewBubbleText = null },
                containerColor = s.surfaceContainerLowest,
                title = { Text(author, color = s.onSurface) },
                text = {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState()),
                    ) {
                        RichChatMessageContent(rawText = body, baseColor = s.onSurface)
                    }
                },
                confirmButton = {
                    TextButton(
                        onClick = {
                            clipboard.setText(AnnotatedString(body))
                            fullViewBubbleText = null
                        },
                    ) { Text("Copy", color = s.primary) }
                },
                dismissButton = {
                    TextButton(onClick = { fullViewBubbleText = null }) { Text("Close", color = s.onSurfaceVariant) }
                },
            )
        }

        // 2. FLOATING TOP OVERLAY: Compact Scrim + Floating AI Character + Floating Action Buttons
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
                // Floating Home & Sidebar Buttons (left)
                Row(
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(top = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                        StitchCircleIconButton(
                            icon = Icons.Default.Home,
                            contentDescription = "Coding home",
                            outlined = true,
                            size = 36.dp,
                            onClick = {
                                sidebarOpen = false
                                vm.closeRun()
                            },
                        )
                    }
                    Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                        StitchCircleIconButton(
                            icon = Icons.Default.Menu,
                            contentDescription = "Sessions & workspace",
                            outlined = true,
                            size = 36.dp,
                            onClick = { sidebarOpen = true },
                        )
                    }
                }

                // Floating Official Coding Character + Compact Frosted Project/Status Pill (center)
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                    modifier = Modifier.align(Alignment.TopCenter),
                ) {
                    StitchCharacterAvatar(
                        label = coderName,
                        accentHex = coderColor,
                        shapeName = coderShape,
                        imageUrl = coderImageUrl,
                        size = 44.dp,
                        floating = true,
                        working = activeRun?.isRunning == true,
                        statusDotColor = if (activeRun?.isRunning == true) s.primary else s.success,
                    )

                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.90f),
                        border = BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 3.dp,
                        modifier = Modifier.clickable { sidebarOpen = true },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(6.dp)
                                    .clip(CircleShape)
                                    .background(if (activeRun?.isRunning == true) s.primary.copy(alpha = workingDotAlpha) else s.success),
                            )
                            Text(
                                text = selectedProject?.name ?: activeRun?.project ?: coderName,
                                style = MaterialTheme.typography.labelMedium,
                                color = s.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            val subtitle = if (activeRun?.isRunning == true) {
                                "• working"
                            } else {
                                state.gitStatus?.branch?.ifBlank { activeRun?.branch } ?: activeRun?.branch
                            }
                            if (!subtitle.isNullOrBlank()) {
                                Text(
                                    text = if (subtitle.startsWith("•")) subtitle else "• $subtitle",
                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                    color = s.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }

                // Floating Action Buttons (right: Files/Diff, Voice Call, Browser)
                Row(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                        StitchCircleIconButton(
                            icon = Icons.Default.FolderOpen,
                            contentDescription = "Files & diff",
                            outlined = true,
                            size = 36.dp,
                            onClick = { vm.openFilesExplorer() },
                        )
                    }
                    Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                        StitchCircleIconButton(
                            icon = Icons.Default.Call,
                            contentDescription = "Voice call",
                            primary = true,
                            size = 36.dp,
                            onClick = { vm.startCodingVoiceCall() },
                        )
                    }
                    Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                        StitchCircleIconButton(
                            icon = Icons.Default.Language,
                            contentDescription = "Agent browser",
                            outlined = true,
                            size = 36.dp,
                            onClick = { vm.openServerBrowser() },
                        )
                    }
                }
            }

            // Floating Mode & Quick Context Pills (just like Cowork's floating thread pills)
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CodingFloatingPill(
                    label = "Agent",
                    selected = codingMode == "agent",
                    onClick = { codingMode = "agent" },
                )
                CodingFloatingPill(
                    label = "Chat",
                    selected = codingMode == "chat",
                    onClick = { codingMode = "chat" },
                )
                CodingFloatingPill(
                    label = if (state.codingPermissions.access == "auto") "Access: Auto" else "Access: Ask",
                    selected = state.codingPermissions.access == "auto",
                    onClick = {
                        vm.updateCodingPermissions(if (state.codingPermissions.access == "auto") "ask" else "auto")
                    },
                )
                state.gitStatus?.takeIf { it.isRepo }?.let { git ->
                    val changes = git.changed.size + git.modified.size + git.untracked.size
                    CodingFloatingPill(
                        label = if (git.clean) "git clean" else "$changes changed",
                        selected = false,
                        onClick = { vm.openFilesExplorer() },
                    )
                }
                if (activeRun != null) {
                    CodingFloatingPill(
                        label = "Folders (${activeRun.taggedFolders.size})",
                        selected = activeRun.taggedFolders.isNotEmpty(),
                        onClick = { showRunFoldersDialog = true },
                    )
                    CodingFloatingPill(
                        label = "+ New",
                        selected = false,
                        onClick = { vm.closeRun() },
                    )
                }
            }
        }

        // 3. FLOATING BOTTOM COMPOSER OVERLAY (matching Cowork Chat)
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
                .imePadding()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // 1-tap AI Model Switcher Pill
                Surface(
                    shape = CircleShape,
                    color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                    border = BorderStroke(1.dp, s.outlineVariant),
                    shadowElevation = 2.dp,
                    modifier = Modifier.clickable {
                        vm.refreshModels()
                        showModelPicker = true
                    },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Default.AutoAwesome, contentDescription = null, tint = s.primary, modifier = Modifier.size(12.dp))
                        Text(
                            text = state.modelsCatalog.effectiveModel?.substringAfterLast('/')?.take(18) ?: "Model",
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                            color = s.onSurface,
                        )
                        Icon(Icons.Default.ExpandMore, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(12.dp))
                    }
                }
                // Effort toggle pill
                Surface(
                    shape = CircleShape,
                    color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                    border = BorderStroke(1.dp, s.outlineVariant),
                    shadowElevation = 2.dp,
                    modifier = Modifier.clickable {
                        effort = when (effort) {
                            "low" -> "medium"
                            "medium" -> "high"
                            else -> "low"
                        }
                    },
                ) {
                    Text(
                        text = effort.replaceFirstChar { it.uppercase() },
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                        color = s.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                    )
                }
                Surface(
                    shape = CircleShape,
                    color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                    border = BorderStroke(1.dp, s.outlineVariant),
                    shadowElevation = 2.dp,
                    modifier = Modifier.clickable { showTagFolderDialog = true },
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
                Spacer(Modifier.weight(1f))
                Surface(
                    shape = CircleShape,
                    color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                    border = BorderStroke(1.dp, s.outlineVariant),
                    shadowElevation = 2.dp,
                    modifier = Modifier.clickable {
                        if (voiceState.active && voiceState.minimized) {
                            vm.setVoiceMinimized(false)
                        } else {
                            vm.startCodingVoiceCall()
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
                Surface(
                    shape = CircleShape,
                    color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                    border = BorderStroke(1.dp, s.outlineVariant),
                    shadowElevation = 2.dp,
                    modifier = Modifier.clickable { sidebarOpen = true },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Default.History, contentDescription = null, tint = s.onSurface, modifier = Modifier.size(13.dp))
                        Text("Sessions (${projectRuns.size})", style = MaterialTheme.typography.labelMedium.copy(fontSize = 11.sp), color = s.onSurface)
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
                label = "codingVoiceComposerMorph",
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
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Surface(
                            shape = CircleShape,
                            color = s.surfaceContainerLowest.copy(alpha = 0.95f),
                            border = BorderStroke(1.dp, s.outlineVariant),
                            shadowElevation = 6.dp,
                            modifier = Modifier.weight(1f),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 14.dp, vertical = 9.dp),
                            ) {
                                if (composer.isEmpty()) {
                                    Text(
                                        text = if (activeRun?.isRunning == true) "Steer run or follow up…" else "What should we build or fix?",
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
                        // Dynamic Send ↔ Stop button: Stop while working & empty, Send as soon as user starts typing!
                        val showStop = activeRun?.isRunning == true && composer.isBlank()
                        Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                            StitchCircleIconButton(
                                icon = if (showStop) Icons.Default.Stop else Icons.Default.ArrowUpward,
                                contentDescription = if (showStop) "Stop run" else "Send",
                                primary = !showStop && composer.isNotBlank() && !state.startingRun,
                                outlined = !showStop && (composer.isBlank() || state.startingRun),
                                danger = showStop,
                                size = 38.dp,
                                onClick = {
                                    if (showStop && activeRun != null) {
                                        vm.stopRun(activeRun.runId)
                                    } else if (!state.startingRun) {
                                        val text = composer.trim()
                                        if (text.isNotEmpty()) {
                                            if (activeRun != null && activeRun.isRunning) {
                                                vm.sendRunMessage(activeRun.runId, text)
                                            } else {
                                                vm.startRun(
                                                    goal = text,
                                                    mode = codingMode,
                                                    provider = state.modelsCatalog.effectiveProvider,
                                                    model = state.modelsCatalog.effectiveModel,
                                                    effort = effort,
                                                )
                                            }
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

        // Floating "Jump to latest" pill: follows the live stream unless the
        // user scrolls up to read; tapping returns to the newest activity.
        AnimatedVisibility(
            visible = activeRun != null && !autoFollow,
            enter = fadeIn(tween(180)) + slideInVertically(tween(200)) { it / 2 },
            exit = fadeOut(tween(140)) + slideOutVertically(tween(160)) { it / 2 },
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .imePadding()
                .padding(bottom = 96.dp),
        ) {
            Surface(
                shape = CircleShape,
                color = s.surfaceContainerLowest.copy(alpha = 0.96f),
                border = BorderStroke(1.dp, s.outlineVariant),
                shadowElevation = 8.dp,
                modifier = Modifier.stitchPressBounce(pressedScale = 0.94f) { autoFollow = true },
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    if (activeRun?.isRunning == true) {
                        Box(
                            modifier = Modifier
                                .size(6.dp)
                                .clip(CircleShape)
                                .background(s.primary.copy(alpha = workingDotAlpha)),
                        )
                    }
                    Text(
                        text = if (activeRun?.isRunning == true) "Jump to live activity" else "Jump to latest",
                        style = MaterialTheme.typography.labelMedium,
                        color = s.onSurface,
                    )
                    Icon(
                        imageVector = Icons.Default.KeyboardArrowDown,
                        contentDescription = null,
                        tint = s.onSurface,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
        }

        // 4. SLIDE-OVER SESSIONS & WORKSPACE SIDEBAR DRAWER
        if (sidebarOpen) {
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding(),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxHeight()
                        .fillMaxWidth(0.82f)
                        .background(s.surfaceContainerLowest)
                        .border(1.dp, s.outlineVariant)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            StitchCharacterAvatar(
                                label = coderName,
                                accentHex = coderColor,
                                shapeName = coderShape,
                                imageUrl = coderImageUrl,
                                size = 38.dp,
                            )
                            Text("Coding workspace", style = MaterialTheme.typography.headlineSmall, color = s.onSurface)
                        }
                        StitchCircleIconButton(icon = Icons.Default.Close, contentDescription = "Close", onClick = { sidebarOpen = false }, size = 36.dp)
                    }

                    // Workspace Features 2x2 Grid (Files / Git diff / Browser / Cron)
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SidebarTile(Icons.Default.FolderOpen, "Files", Modifier.weight(1f)) {
                                sidebarOpen = false
                                vm.openFilesExplorer()
                            }
                            SidebarTile(Icons.Default.Commit, "Git diff", Modifier.weight(1f)) {
                                sidebarOpen = false
                                vm.openFilesExplorer()
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SidebarTile(Icons.Default.Language, "Browser", Modifier.weight(1f)) {
                                sidebarOpen = false
                                vm.openServerBrowser()
                            }
                            SidebarTile(Icons.Default.Schedule, "Cron", Modifier.weight(1f)) {
                                sidebarOpen = false
                                vm.openSchedules()
                            }
                        }
                    }

                    // Projects selector + Add / Remove Project
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Projects (${state.projects.size})", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (selectedProject != null) {
                                Text(
                                    text = "Remove",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = s.error,
                                    modifier = Modifier.clickable {
                                        sidebarOpen = false
                                        projectToDelete = selectedProject
                                    },
                                )
                            }
                            Text(
                                text = "+ Add project",
                                style = MaterialTheme.typography.labelMedium,
                                color = s.primary,
                                modifier = Modifier.clickable {
                                    sidebarOpen = false
                                    showCreateProjectDialog = true
                                },
                            )
                        }
                    }
                    if (state.projects.isNotEmpty()) {
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            state.projects.forEach { proj ->
                                val sel = proj.path == state.selectedProjectPath
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(if (sel) s.primary else s.surfaceContainerLow)
                                        .clickable { vm.selectProject(proj.path) }
                                        .padding(horizontal = 10.dp, vertical = 5.dp),
                                ) {
                                    if (proj.external) {
                                        Icon(
                                            Icons.Default.FolderOpen,
                                            contentDescription = "Local folder",
                                            tint = if (sel) s.onPrimary else s.primary,
                                            modifier = Modifier.size(13.dp),
                                        )
                                    }
                                    Text(proj.name, style = MaterialTheme.typography.labelSmall, color = if (sel) s.onPrimary else s.onSurface)
                                }
                            }
                        }
                    }

                    // Sessions List (scoped strictly to the selected project)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Sessions (${projectRuns.size})", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                        Text(
                            text = "+ New",
                            style = MaterialTheme.typography.labelMedium,
                            color = s.primary,
                            modifier = Modifier.clickable {
                                vm.closeRun()
                                sidebarOpen = false
                            },
                        )
                    }

                    if (projectRuns.isEmpty()) {
                        Text(
                            text = "No sessions in this project yet.",
                            style = MaterialTheme.typography.bodySmall,
                            color = s.onSurfaceVariant,
                        )
                    } else {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(projectRuns, key = { "sb_${it.runId}" }) { run ->
                            val isSel = run.runId == activeRun?.runId
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(if (isSel) s.secondaryContainer else s.surfaceContainerLow)
                                    .clickable {
                                        vm.openRun(run.runId)
                                        sidebarOpen = false
                                    }
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        text = run.goal.ifBlank { "Untitled session" },
                                        style = MaterialTheme.typography.labelMedium,
                                        color = if (isSel) s.onSecondaryContainer else s.onSurface,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = "${run.status.replaceFirstChar { it.uppercase() }} • ${run.project ?: "workspace"}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = s.onSurfaceVariant,
                                        maxLines = 1,
                                    )
                                }
                                IconButton(
                                    onClick = { runToDelete = run },
                                    modifier = Modifier.size(28.dp),
                                ) {
                                    Icon(
                                        Icons.Default.DeleteOutline,
                                        contentDescription = "Delete session",
                                        tint = s.onSurfaceVariant,
                                        modifier = Modifier.size(16.dp),
                                    )
                                }
                            }
                        }
                    }
                    }
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .background(Color.Black.copy(alpha = 0.45f))
                        .clickable { sidebarOpen = false },
                )
            }
        }
    }

    if (showCheckpoints && activeRun != null) {
        AlertDialog(
            onDismissRequest = { showCheckpoints = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Git Checkpoints", color = s.onSurface) },
            text = {
                if (state.activeCheckpoints.isEmpty()) {
                    Text("No checkpoints recorded for this run yet.", color = s.onSurfaceVariant)
                } else {
                    Column(
                        modifier = Modifier.verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        state.activeCheckpoints.forEach { cp ->
                            StitchCard(modifier = Modifier.fillMaxWidth(), containerColor = s.surfaceContainerLow) {
                                Row(
                                    modifier = Modifier.padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(cp.label.ifBlank { cp.id }, style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                                        Text(cp.ref.ifBlank { cp.createdAt }, style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                    }
                                    TextButton(onClick = {
                                        vm.restoreCheckpoint(activeRun.runId, cp.id)
                                        showCheckpoints = false
                                    }) { Text("Restore", color = s.primary) }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showCheckpoints = false }) { Text("Close", color = s.onSurfaceVariant) } },
        )
    }

    if (showCreateProjectDialog) {
        CodingProjectPickerDialog(
            projects = state.projects,
            selectedProjectPath = state.selectedProjectPath,
            browseState = state.browseState,
            browseLoading = state.browseLoading,
            onBrowse = { vm.loadBrowseDirectory(it) },
            onSelectProject = { vm.selectProject(it) },
            onRegisterLocalFolder = { path, name -> vm.registerLocalProjectFolder(path, name) },
            onCreateCloudFolder = { name -> vm.createProject(name) },
            onDismiss = { showCreateProjectDialog = false },
        )
    }

    val deletingProject = projectToDelete
    if (deletingProject != null) {
        DeleteProjectDialog(
            project = deletingProject,
            onDelete = { deleteFiles -> vm.deleteProject(deletingProject, deleteFiles) },
            onDismiss = { projectToDelete = null },
        )
    }

    val deletingRun = runToDelete
    if (deletingRun != null) {
        AlertDialog(
            onDismissRequest = { runToDelete = null },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Delete coding session?", color = s.onSurface) },
            text = {
                Text(
                    text = deletingRun.goal.ifBlank { "This session" }.take(120),
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.deleteRun(deletingRun.runId)
                    runToDelete = null
                }) { Text("Delete", color = s.error) }
            },
            dismissButton = { TextButton(onClick = { runToDelete = null }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    if (showRunFoldersDialog && activeRun != null) {
        RunFoldersDialog(
            taggedFolders = activeRun.taggedFolders,
            writableFolders = activeRun.writableFolders,
            browseState = state.browseState,
            browseLoading = state.browseLoading,
            onBrowse = { vm.loadBrowseDirectory(it) },
            onAddFolder = { vm.addRunFolder(activeRun.runId, it) },
            onSetWritable = { path, writable -> vm.setRunFolderWritable(activeRun.runId, path, writable) },
            onRemoveFolder = { vm.removeRunFolder(activeRun.runId, it) },
            onDismiss = { showRunFoldersDialog = false },
        )
    }

    if (showTagFolderDialog) {
        var folderInput by remember { mutableStateOf(state.selectedProjectPath) }
        AlertDialog(
            onDismissRequest = { showTagFolderDialog = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Tag folder in prompt", color = s.onSurface) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    state.projects.forEach { proj ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (folderInput == proj.path) s.secondaryContainer else s.surfaceContainerLow)
                                .clickable { folderInput = proj.path }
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
                    StitchInputField(
                        value = folderInput,
                        onValueChange = { folderInput = it },
                        label = "Folder path",
                        placeholder = "apps/android-native",
                        mono = true,
                    )
                }
            },
            confirmButton = {
                TextButton(
                    enabled = folderInput.isNotBlank(),
                    onClick = {
                        val tag = " [folder: ${folderInput.trim()}] "
                        composer = if (composer.isBlank()) tag.trimStart() else "$composer$tag"
                        showTagFolderDialog = false
                    },
                ) { Text("Insert tag", color = s.primary) }
            },
            dismissButton = { TextButton(onClick = { showTagFolderDialog = false }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    if (showModelPicker) {
        ModelPickerDialog(
            title = "Switch AI Model",
            catalog = state.modelsCatalog,
            currentProvider = state.modelsCatalog.effectiveProvider,
            currentModel = state.modelsCatalog.effectiveModel,
            onRefresh = { vm.refreshModels(forceRefresh = true) },
            onSelect = { provider, model -> vm.selectWorkspaceModel(provider, model) },
            onDismiss = { showModelPicker = false },
        )
    }
}

private fun nextEffort(current: String): String = when (current) {
    "low" -> "medium"
    "medium" -> "high"
    else -> "low"
}

@Composable
private fun CodingLandingPage(
    state: AppUiState,
    vm: GituAppViewModel,
    coderName: String,
    coderShape: String,
    coderColor: String,
    coderImageUrl: String?,
    codingMode: String,
    onModeChange: (String) -> Unit,
    effort: String,
    onEffortChange: (String) -> Unit,
    composer: String,
    onComposerChange: (String) -> Unit,
    onOpenProjects: () -> Unit,
    onOpenModelPicker: () -> Unit,
) {
    val s = LocalStitchPalette.current
    val selectedProject = state.projects.firstOrNull { it.path == state.selectedProjectPath }
    val projectRuns = remember(state.runs, state.selectedProjectPath) {
        state.runs.filter { vm.isRunForProject(it, state.selectedProjectPath) }
    }
    val canSend = composer.isNotBlank() && state.selectedProjectPath.isNotBlank() && !state.startingRun
    val send: () -> Unit = {
        val text = composer.trim()
        if (text.isNotEmpty() && state.selectedProjectPath.isNotBlank() && !state.startingRun) {
            vm.startRun(
                goal = text,
                mode = codingMode,
                provider = state.modelsCatalog.effectiveProvider,
                model = state.modelsCatalog.effectiveModel,
                effort = effort,
            )
            onComposerChange("")
        }
    }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface)
            .statusBarsPadding(),
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            item(key = "landing_header") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    StitchCharacterAvatar(
                        label = coderName,
                        accentHex = coderColor,
                        shapeName = coderShape,
                        imageUrl = coderImageUrl,
                        size = 56.dp,
                        floating = true,
                        working = false,
                    )
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("Code workspace", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                        Text("What shall we build?", style = MaterialTheme.typography.headlineSmall, color = s.onSurface)
                        Text("Choose a project and describe your task.", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                    }
                }
            }
            item(key = "landing_project") {
                val isLocal = selectedProject?.external == true
                StitchCard(modifier = Modifier.fillMaxWidth(), onClick = onOpenProjects) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(s.surfaceContainerLow),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = if (isLocal) Icons.Default.FolderOpen else Icons.Default.Cloud,
                                contentDescription = null,
                                tint = s.primary,
                                modifier = Modifier.size(20.dp),
                            )
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("Project", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                            Text(
                                text = selectedProject?.name ?: "Choose a project",
                                style = MaterialTheme.typography.titleSmall,
                                color = s.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = when {
                                    selectedProject == null -> "Local folder or cloud folder"
                                    isLocal -> "Local folder • ${selectedProject.path}"
                                    else -> "Cloud folder • ${selectedProject.path}"
                                },
                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                color = s.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Icon(Icons.Default.ChevronRight, contentDescription = "Change project", tint = s.onSurfaceVariant, modifier = Modifier.size(20.dp))
                    }
                }
            }
            item(key = "landing_composer") {
                StitchCard(modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
                            if (composer.isEmpty()) {
                                Text(
                                    text = "What would you like to build or fix?",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = s.onSurfaceVariant,
                                )
                            }
                            BasicTextField(
                                value = composer,
                                onValueChange = onComposerChange,
                                textStyle = MaterialTheme.typography.bodyMedium.copy(color = s.onSurface),
                                cursorBrush = SolidColor(s.primary),
                                maxLines = 6,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Row(
                                modifier = Modifier
                                    .weight(1f)
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CodingFloatingPill("Agent", codingMode == "agent") { onModeChange("agent") }
                                CodingFloatingPill("Chat", codingMode == "chat") { onModeChange("chat") }
                                Surface(
                                    shape = CircleShape,
                                    color = s.surfaceContainerLowest,
                                    border = BorderStroke(1.dp, s.outlineVariant),
                                    modifier = Modifier.clickable(onClick = onOpenModelPicker),
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        Icon(Icons.Default.AutoAwesome, contentDescription = null, tint = s.primary, modifier = Modifier.size(12.dp))
                                        Text(
                                            text = state.modelsCatalog.effectiveModel?.substringAfterLast('/')?.take(18) ?: "Model",
                                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                            color = s.onSurface,
                                        )
                                    }
                                }
                                Surface(
                                    shape = CircleShape,
                                    color = s.surfaceContainerLowest,
                                    border = BorderStroke(1.dp, s.outlineVariant),
                                    modifier = Modifier.clickable { onEffortChange(effort) },
                                ) {
                                    Text(
                                        text = effort.replaceFirstChar { it.uppercase() },
                                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                        color = s.onSurfaceVariant,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                                    )
                                }
                            }
                            Box(modifier = Modifier.shadow(4.dp, CircleShape)) {
                                StitchCircleIconButton(
                                    icon = Icons.Default.ArrowUpward,
                                    contentDescription = "Start task",
                                    primary = canSend,
                                    outlined = !canSend,
                                    size = 38.dp,
                                    onClick = send,
                                )
                            }
                        }
                    }
                }
            }
            item(key = "landing_samples") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        "Review this project and suggest improvements",
                        "Find and fix a bug, then verify the change",
                    ).forEach { text ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(s.surfaceContainerLowest)
                                .border(1.dp, s.outlineVariant, RoundedCornerShape(14.dp))
                                .clickable { onComposerChange(text) }
                                .padding(horizontal = 14.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Icon(Icons.Default.AutoAwesome, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(14.dp))
                            Text(text, style = MaterialTheme.typography.bodySmall, color = s.onSurface, modifier = Modifier.weight(1f))
                        }
                    }
                }
            }
            item(key = "landing_sessions_header") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("Recent sessions", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                    Text(
                        text = "${projectRuns.size} in ${selectedProject?.name ?: "this project"}",
                        style = MaterialTheme.typography.labelSmall,
                        color = s.onSurfaceVariant,
                    )
                }
            }
            if (projectRuns.isEmpty()) {
                item(key = "landing_sessions_empty") {
                    Text(
                        text = if (selectedProject == null) {
                            "Choose a project to see its sessions."
                        } else {
                            "No sessions in this project yet. Describe a task above to start one."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(s.surfaceContainerLowest)
                            .border(1.dp, s.outlineVariant, RoundedCornerShape(14.dp))
                            .padding(14.dp),
                    )
                }
            } else {
                items(projectRuns.take(15), key = { "landing_run_${it.runId}" }) { run ->
                    val needsAttention = run.needsInput
                    val dotColor = when {
                        needsAttention -> s.warning
                        run.isRunning -> s.primary
                        run.status == "failed" || run.status == "blocked" || run.status == "aborted" -> s.error
                        else -> s.onSurfaceVariant
                    }
                    val statusLabel = when {
                        needsAttention -> "Needs you"
                        run.isRunning -> "Working"
                        else -> run.status.replace('_', ' ').replaceFirstChar { it.uppercase() }
                    }
                    StitchCard(
                        modifier = Modifier.fillMaxWidth(),
                        cornerRadius = 16.dp,
                        onClick = { vm.openRun(run.runId) },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .clip(CircleShape)
                                    .background(dotColor),
                            )
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    text = run.goal.ifBlank { "Untitled session" },
                                    style = MaterialTheme.typography.labelLarge,
                                    color = s.onSurface,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = "$statusLabel • ${formatShortTime(run.startedAt)}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = dotColor,
                                    maxLines = 1,
                                )
                            }
                            Icon(Icons.Default.ChevronRight, contentDescription = "Open session", tint = s.onSurfaceVariant, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CodingFloatingPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val s = LocalStitchPalette.current
    Surface(
        shape = CircleShape,
        color = if (selected) s.primary else s.surfaceContainerLowest.copy(alpha = 0.92f),
        border = BorderStroke(1.dp, if (selected) s.primary else s.outlineVariant),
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
private fun SidebarTile(icon: ImageVector, label: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val s = LocalStitchPalette.current
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(s.surfaceContainerLow)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(icon, contentDescription = null, tint = s.primary, modifier = Modifier.size(18.dp))
        Text(label, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
    }
}

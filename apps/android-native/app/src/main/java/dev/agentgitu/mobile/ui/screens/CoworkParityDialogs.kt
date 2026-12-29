package dev.agentgitu.mobile.ui.screens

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
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.agentgitu.mobile.data.model.*
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.AppUiState
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive

data class SpecialistTemplate(
    val name: String,
    val tagline: String,
    val systemPrompt: String,
    val shape: String,
    val color: String,
    val allowShell: Boolean,
    val allowWrites: Boolean,
    val chiefOfStaff: Boolean = false,
)

val SPECIALIST_TEMPLATES = listOf(
    SpecialistTemplate(
        name = "Forge",
        tagline = "Principal Software Engineer",
        systemPrompt = "You are a pragmatic principal engineer. Read files before modifying, run tests to verify fixes, and summarize concrete diffs.",
        shape = "dot-hexa",
        color = "#3fd68f",
        allowShell = true,
        allowWrites = true,
    ),
    SpecialistTemplate(
        name = "Nova",
        tagline = "Research & Synthesis Lead",
        systemPrompt = "You research complex questions thoroughly, verify sources, and deliver concise structured briefs with concrete citations.",
        shape = "dot-orb",
        color = "#6ea8fe",
        allowShell = false,
        allowWrites = false,
    ),
    SpecialistTemplate(
        name = "Atlas",
        tagline = "Chief of Staff",
        systemPrompt = "You coordinate teammates, prioritize incoming work, resolve routine policy decisions, and escalate critical blockers clearly.",
        shape = "dot-crown",
        color = "#f6c177",
        allowShell = false,
        allowWrites = true,
        chiefOfStaff = true,
    ),
    SpecialistTemplate(
        name = "Pixel",
        tagline = "Product & UI Specialist",
        systemPrompt = "You inspect live UI and desktop workflows, identify visual/UX bugs, and propose clean accessible fixes.",
        shape = "dot-pill",
        color = "#f28fad",
        allowShell = false,
        allowWrites = true,
    ),
)

@Composable
fun CoworkSpacesDialog(
    state: AppUiState,
    vm: GituAppViewModel,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    var newName by remember { mutableStateOf("") }
    var selectedCopyIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var renamingSpace by remember { mutableStateOf<CoworkSpace?>(null) }
    var renameText by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Spaces", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 420.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = "Each Space isolates its own teammates, conversations, memories, and runs.",
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
                state.spaces.forEach { sp ->
                    val isActive = sp.id == state.activeSpace?.id
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = if (isActive) s.primary.copy(alpha = 0.12f) else s.surfaceContainerLow,
                        border = BorderStroke(1.dp, if (isActive) s.primary else s.outlineVariant),
                        modifier = Modifier.clickable {
                            if (!isActive) {
                                vm.switchSpace(sp.id)
                                onDismiss()
                            }
                        },
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(sp.name, style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                                Text(
                                    text = buildString {
                                        if (isActive) append("Active")
                                        if (sp.isDefault) {
                                            if (isNotEmpty()) append(" · ")
                                            append("Default")
                                        }
                                    }.ifBlank { "Tap to switch" },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (isActive) s.primary else s.onSurfaceVariant,
                                )
                            }
                            IconButton(
                                onClick = {
                                    renamingSpace = sp
                                    renameText = sp.name
                                },
                                modifier = Modifier.size(30.dp),
                            ) {
                                Icon(Icons.Default.Edit, contentDescription = "Rename space", tint = s.onSurfaceVariant, modifier = Modifier.size(16.dp))
                            }
                            if (!sp.isDefault) {
                                IconButton(
                                    onClick = { vm.deleteSpace(sp.id) },
                                    modifier = Modifier.size(30.dp),
                                ) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete space", tint = s.error, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }

                HorizontalDivider(color = s.outlineVariant)
                Text("Create new space", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                StitchInputField(
                    value = newName,
                    onValueChange = { newName = it },
                    label = "Space name",
                    placeholder = "Work / Studio",
                )
                if (state.teammates.isNotEmpty()) {
                    Text("Copy teammates from current space:", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                    state.teammates.forEach { ag ->
                        val checked = ag.id in selectedCopyIds
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    selectedCopyIds = if (checked) selectedCopyIds - ag.id else selectedCopyIds + ag.id
                                }
                                .padding(horizontal = 4.dp, vertical = 2.dp),
                        ) {
                            Checkbox(checked = checked, onCheckedChange = {
                                selectedCopyIds = if (it) selectedCopyIds + ag.id else selectedCopyIds - ag.id
                            })
                            Text("@${ag.name}", style = MaterialTheme.typography.bodySmall, color = s.onSurface)
                        }
                    }
                }
                StitchPrimaryButton(
                    text = "Create & switch",
                    enabled = newName.isNotBlank(),
                    onClick = {
                        vm.createSpace(newName, selectedCopyIds.toList())
                        onDismiss()
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close", color = s.onSurfaceVariant) } },
    )

    val editing = renamingSpace
    if (editing != null) {
        AlertDialog(
            onDismissRequest = { renamingSpace = null },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Rename Space", color = s.onSurface) },
            text = {
                StitchInputField(value = renameText, onValueChange = { renameText = it }, label = "Name")
            },
            confirmButton = {
                TextButton(
                    enabled = renameText.isNotBlank(),
                    onClick = {
                        vm.renameSpace(editing.id, renameText)
                        renamingSpace = null
                    },
                ) { Text("Save", color = s.primary) }
            },
            dismissButton = { TextButton(onClick = { renamingSpace = null }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }
}

@Composable
fun CoworkSearchDialog(
    state: AppUiState,
    vm: GituAppViewModel,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    var query by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Search all Cowork sessions", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 420.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.Bottom,
                ) {
                    Box(modifier = Modifier.weight(1f)) {
                        StitchInputField(
                            value = query,
                            onValueChange = { query = it },
                            label = "Query",
                            placeholder = "Search messages across all chats…",
                        )
                    }
                    StitchPrimaryButton(
                        text = "Search",
                        enabled = query.isNotBlank() && !state.coworkSearching,
                        onClick = { vm.searchCowork(query) },
                    )
                }
                if (state.coworkSearching) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (state.coworkSearchHits.isEmpty()) {
                        Text(
                            text = if (query.isBlank()) "Enter keywords to search across all conversations." else "No matching messages.",
                            style = MaterialTheme.typography.bodySmall,
                            color = s.onSurfaceVariant,
                        )
                    } else {
                        state.coworkSearchHits.forEach { hit ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = s.surfaceContainerLow,
                                border = BorderStroke(1.dp, s.outlineVariant),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        vm.openConversation(hit.conversationId, hit.threadId ?: "main")
                                        onDismiss()
                                    },
                            ) {
                                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Text(
                                            text = hit.conversationTitle.ifBlank { "Conversation" },
                                            style = MaterialTheme.typography.labelMedium,
                                            color = s.primary,
                                        )
                                        Text(hit.sender, style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                    }
                                    Text(
                                        text = hit.text,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = s.onSurface,
                                        maxLines = 3,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close", color = s.onSurfaceVariant) } },
    )
}

@Composable
fun CoworkWorkspaceInspectorDialog(
    state: AppUiState,
    vm: GituAppViewModel,
    conversationId: String,
    members: List<Teammate>,
    initialWidgetId: String? = null,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    val view = state.activeTeamView
    var section by remember { mutableStateOf(if (initialWidgetId != null) "widgets" else "missions") } // "missions" | "widgets" | "coding" | "history"
    var missionGoal by remember { mutableStateOf("") }
    var missionCriteriaText by remember { mutableStateOf("") }
    var missionMaxTurnsText by remember { mutableStateOf("12") }
    var missionBudgetText by remember { mutableStateOf("") }
    var missionAgentId by remember { mutableStateOf(members.firstOrNull()?.id.orEmpty()) }
    var openedWidgetId by remember { mutableStateOf(initialWidgetId) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Conversation Workbench", color = s.onSurface) },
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
                        "missions" to "Missions (${view?.missions?.size ?: 0})",
                        "widgets" to "Widgets (${view?.widgets?.size ?: 0})",
                        "coding" to "Coding (${view?.codingTasks?.size ?: 0})",
                        "history" to "Activity (${view?.workHistory?.size ?: 0})",
                    ).forEach { (id, label) ->
                        Surface(
                            shape = CircleShape,
                            color = if (section == id) s.primary else s.surfaceContainerLow,
                            modifier = Modifier.clickable { section = id },
                        ) {
                            Text(
                                text = label,
                                style = MaterialTheme.typography.labelSmall,
                                color = if (section == id) s.onPrimary else s.onSurface,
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
                    when (section) {
                        "missions" -> {
                            StitchInputField(
                                value = missionGoal,
                                onValueChange = { missionGoal = it },
                                label = "New autonomous mission",
                                placeholder = "Build the landing page and verify all tests pass…",
                            )
                            StitchInputField(
                                value = missionCriteriaText,
                                onValueChange = { missionCriteriaText = it },
                                label = "Acceptance criteria (optional, one per line)",
                                placeholder = "Tests pass\nPreview renders cleanly",
                                singleLine = false,
                                maxLines = 3,
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Box(modifier = Modifier.weight(1f)) {
                                    StitchInputField(
                                        value = missionMaxTurnsText,
                                        onValueChange = { missionMaxTurnsText = it.filter(Char::isDigit) },
                                        label = "Max sessions",
                                        placeholder = "12",
                                    )
                                }
                                Box(modifier = Modifier.weight(1f)) {
                                    StitchInputField(
                                        value = missionBudgetText,
                                        onValueChange = { missionBudgetText = it },
                                        label = "Budget USD (opt)",
                                        placeholder = "5.00",
                                    )
                                }
                            }
                            if (members.size > 1) {
                                Row(
                                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    members.forEach { m ->
                                        val sel = m.id == missionAgentId
                                        Surface(
                                            shape = CircleShape,
                                            color = if (sel) s.primary else s.surfaceContainerLow,
                                            modifier = Modifier.clickable { missionAgentId = m.id },
                                        ) {
                                            Text(
                                                text = "@${m.name}",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = if (sel) s.onPrimary else s.onSurface,
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                                            )
                                        }
                                    }
                                }
                            }
                            StitchPrimaryButton(
                                text = "Launch mission",
                                enabled = missionGoal.isNotBlank(),
                                onClick = {
                                    val criteria = missionCriteriaText.lines().map { it.trim() }.filter { it.isNotEmpty() }
                                    val maxTurns = missionMaxTurnsText.toIntOrNull()?.coerceAtLeast(1) ?: 12
                                    val budget = missionBudgetText.trim().removePrefix("$").toDoubleOrNull()?.takeIf { it > 0.0 }
                                    vm.createMission(
                                        conversationId = conversationId,
                                        goal = missionGoal,
                                        agentId = missionAgentId.ifBlank { null },
                                        criteria = criteria,
                                        maxTurns = maxTurns,
                                        budgetUsd = budget,
                                    )
                                    missionGoal = ""
                                    missionCriteriaText = ""
                                    missionMaxTurnsText = "12"
                                    missionBudgetText = ""
                                },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            view?.missions.orEmpty().forEach { m ->
                                val tone = when (m.status) {
                                    "running", "done" -> BadgeTone.SUCCESS
                                    "blocked" -> BadgeTone.WARNING
                                    "paused" -> BadgeTone.PRIMARY
                                    "failed" -> BadgeTone.ERROR
                                    else -> BadgeTone.NEUTRAL
                                }
                                val statusLabel = when (m.status) {
                                    "blocked" -> "NEEDS INPUT"
                                    else -> m.status.uppercase()
                                }
                                val budgetText = buildString {
                                    if (m.budgetSpentUsd != null) {
                                        append(" · $${"%.2f".format(m.budgetSpentUsd)}")
                                        if (m.budget != null && m.budget.maxCostUsd > 0) {
                                            append("/$${"%.2f".format(m.budget.maxCostUsd)}")
                                        }
                                    }
                                }
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = s.surfaceContainerLow,
                                    border = BorderStroke(1.dp, s.outlineVariant),
                                ) {
                                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                        ) {
                                            StitchBadge(text = statusLabel, tone = tone)
                                            Text(
                                                text = "Session ${m.turns}/${m.maxTurns}$budgetText",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = s.onSurfaceVariant,
                                            )
                                        }
                                        Text(m.goal, style = MaterialTheme.typography.bodySmall, color = s.onSurface)
                                        if (m.criteria.isNotEmpty()) {
                                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                                m.criteria.forEachIndexed { idx, crit ->
                                                    val met = m.criteriaMet.getOrNull(idx) == true
                                                    Text(
                                                        text = "${if (met) "✓" else "○"} $crit",
                                                        style = MaterialTheme.typography.labelSmall,
                                                        color = if (met) s.primary else s.onSurfaceVariant,
                                                    )
                                                }
                                            }
                                        }
                                        val detail = when {
                                            m.status == "blocked" && !m.blockers.isNullOrBlank() -> m.blockers
                                            !m.result.isNullOrBlank() -> m.result
                                            m.progress.isNotBlank() -> m.progress
                                            else -> null
                                        }
                                        if (!detail.isNullOrBlank()) {
                                            Text(
                                                text = detail,
                                                style = MaterialTheme.typography.labelSmall,
                                                color = if (m.status == "blocked") s.error else s.onSurfaceVariant,
                                                maxLines = 3,
                                            )
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            if (m.status == "running") {
                                                TextButton(onClick = { vm.pauseMission(m.id) }) {
                                                    Text("Pause", color = s.primary)
                                                }
                                            }
                                            if (m.status == "paused" || m.status == "blocked") {
                                                TextButton(onClick = { vm.resumeMission(m.id) }) {
                                                    Text("Resume", color = s.primary)
                                                }
                                            }
                                            if (m.status == "failed" && m.stoppedForBudget) {
                                                TextButton(onClick = {
                                                    val base = maxOf(m.budget?.maxCostUsd ?: 0.0, m.budgetSpentUsd ?: 0.0)
                                                    vm.raiseMissionBudget(m.id, ((base + 5.0) * 100.0).toInt() / 100.0)
                                                }) { Text("+$5 & resume", color = s.primary) }
                                            }
                                            if (m.status == "running" || m.status == "paused" || m.status == "blocked") {
                                                TextButton(onClick = { vm.cancelMission(m.id) }) {
                                                    Text("Cancel", color = s.error)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        "widgets" -> {
                            val widgets = view?.widgets.orEmpty().filterNot { it.isArchived }
                            if (widgets.isEmpty()) {
                                Text("No widgets in this conversation yet.", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                            } else {
                                widgets.forEach { w ->
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = s.surfaceContainerLow,
                                        border = BorderStroke(1.dp, s.outlineVariant),
                                        modifier = Modifier.clickable { openedWidgetId = w.id },
                                    ) {
                                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically,
                                            ) {
                                                Text(w.title, style = MaterialTheme.typography.titleSmall, color = s.onSurface, modifier = Modifier.weight(1f))
                                                IconButton(onClick = { vm.deleteWidget(w.id) }, modifier = Modifier.size(28.dp)) {
                                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete widget", tint = s.error, modifier = Modifier.size(16.dp))
                                                }
                                            }
                                            if (w.kind == "list") {
                                                val itemsArr = w.data["items"] as? JsonArray
                                                itemsArr?.forEachIndexed { idx, el ->
                                                    val obj = el as? JsonObject ?: return@forEachIndexed
                                                    val text = obj["text"]?.jsonPrimitive?.contentOrNull.orEmpty()
                                                    val done = obj["done"]?.jsonPrimitive?.booleanOrNull == true
                                                    Row(
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .clickable { vm.toggleWidgetChecklist(w.id, idx, !done) },
                                                    ) {
                                                        Checkbox(checked = done, onCheckedChange = { vm.toggleWidgetChecklist(w.id, idx, it) })
                                                        Text(text, style = MaterialTheme.typography.bodySmall, color = s.onSurface)
                                                    }
                                                }
                                            } else {
                                                Text(
                                                    widgetCardPreview(w),
                                                    style = MaterialTheme.typography.bodySmall,
                                                    color = s.onSurfaceVariant,
                                                    maxLines = 3,
                                                    overflow = TextOverflow.Ellipsis,
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        "coding" -> {
                            val coding = view?.codingTasks.orEmpty()
                            val subs = view?.subAgentNodes.orEmpty()
                            if (coding.isEmpty() && subs.isEmpty()) {
                                Text("No delegated coding tasks or subagents yet.", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                            }
                            coding.forEach { task ->
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = s.surfaceContainerLow,
                                    border = BorderStroke(1.dp, if (task.needsAttention) s.tertiary else s.outlineVariant),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable {
                                            vm.openCodingRunFromCowork(task.runId)
                                            onDismiss()
                                        },
                                ) {
                                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                        ) {
                                            StitchBadge(
                                                text = if (task.needsAttention) "Needs input" else task.status.uppercase(),
                                                tone = if (task.needsAttention) BadgeTone.WARNING else BadgeTone.PRIMARY,
                                            )
                                            task.project?.let {
                                                Text(it, style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                            }
                                        }
                                        Text(task.goal, style = MaterialTheme.typography.bodySmall, color = s.onSurface, maxLines = 3)
                                    }
                                }
                            }
                            if (subs.isNotEmpty()) {
                                Text("Subagents", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                                subs.forEach { sub ->
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = s.surfaceContainerLow,
                                    ) {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(10.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Column(modifier = Modifier.weight(1f)) {
                                                Text(sub.role, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                                Text(sub.objective, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant, maxLines = 2)
                                            }
                                            StitchBadge(text = sub.status, tone = BadgeTone.NEUTRAL)
                                        }
                                    }
                                }
                            }
                        }

                        else -> {
                            val hist = view?.workHistory.orEmpty()
                            if (hist.isEmpty()) {
                                Text("No tool activity recorded yet.", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                            } else {
                                hist.takeLast(30).reversed().forEach { item ->
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = s.surfaceContainerLow,
                                    ) {
                                        Column(modifier = Modifier.padding(9.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                            ) {
                                                Text("@${item.agentName} · ${item.tool}", style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                                Text(
                                                    text = if (item.ok) "OK" else "Blocked",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = if (item.ok) s.success else s.error,
                                                )
                                            }
                                            if (item.publicUpdate.isNotBlank()) {
                                                Text(item.publicUpdate, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant, maxLines = 2)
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
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close", color = s.onSurfaceVariant) } },
    )

    val openedWidget = openedWidgetId?.let { id -> view?.widgets?.firstOrNull { it.id == id } }
    if (openedWidget != null) {
        WidgetPanelDialog(widget = openedWidget, vm = vm, onDismiss = { openedWidgetId = null })
    }
}

@Composable
fun CoworkTemplatesDialog(
    onCreateTemplate: (SpecialistTemplate) -> Unit,
    onDeleteAll: () -> Unit,
    hasTeammates: Boolean,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    var confirmDeleteAll by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Specialist Templates", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 400.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                SPECIALIST_TEMPLATES.forEach { tpl ->
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = s.surfaceContainerLow,
                        border = BorderStroke(1.dp, s.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                onCreateTemplate(tpl)
                                onDismiss()
                            },
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            StitchCharacterAvatar(
                                label = tpl.name,
                                accentHex = tpl.color,
                                shapeName = tpl.shape,
                                size = 40.dp,
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(tpl.name, style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                                Text(tpl.tagline, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                            }
                            StitchBadge(text = "Add", tone = BadgeTone.PRIMARY)
                        }
                    }
                }
                if (hasTeammates) {
                    HorizontalDivider(color = s.outlineVariant)
                    if (!confirmDeleteAll) {
                        StitchSecondaryButton(
                            text = "Delete all teammates",
                            icon = Icons.Default.DeleteSweep,
                            outlined = true,
                            onClick = { confirmDeleteAll = true },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    } else {
                        Text(
                            text = "Are you sure? This removes all teammates in the active space.",
                            style = MaterialTheme.typography.bodySmall,
                            color = s.error,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StitchSecondaryButton(
                                text = "Cancel",
                                outlined = true,
                                onClick = { confirmDeleteAll = false },
                                modifier = Modifier.weight(1f),
                            )
                            StitchPrimaryButton(
                                text = "Delete all",
                                onClick = {
                                    onDeleteAll()
                                    onDismiss()
                                },
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close", color = s.onSurfaceVariant) } },
    )
}

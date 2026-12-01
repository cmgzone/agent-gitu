package dev.agentgitu.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.agentgitu.mobile.data.model.*
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.AppUiState
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel

private fun vaultCategoryIcon(category: String): ImageVector = when (category) {
    "card" -> Icons.Default.CreditCard
    "identity" -> Icons.Default.Person
    "note" -> Icons.Default.Description
    else -> Icons.Default.VpnKey
}

private fun vaultCategoryLabel(category: String): String = when (category) {
    "card" -> "Card"
    "identity" -> "Identity"
    "note" -> "Secure Note"
    else -> "Login"
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VaultScreen(
    state: AppUiState,
    vm: GituAppViewModel,
    onBack: () -> Unit,
) {
    val s = LocalStitchPalette.current
    var categoryFilter by remember { mutableStateOf("all") }
    var searchQuery by remember { mutableStateOf("") }
    var showEditor by remember { mutableStateOf(false) }
    var editingMeta by remember { mutableStateOf<PersonalVaultItemMeta?>(null) }
    var deletingMeta by remember { mutableStateOf<PersonalVaultItemMeta?>(null) }

    val filteredItems = remember(state.vaultItems, categoryFilter, searchQuery) {
        val q = searchQuery.trim().lowercase()
        state.vaultItems.filter { item ->
            val catOk = categoryFilter == "all" || item.category == categoryFilter
            val queryOk = q.isEmpty() || "${item.label} ${item.summary} ${item.sites.joinToString(" ")}".lowercase().contains(q)
            catOk && queryOk
        }
    }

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
                Text("Personal Vault", style = MaterialTheme.typography.titleLarge, color = s.onSurface)
                Text(
                    text = if (state.vaultPolicy.agentAccessEnabled) {
                        "${state.vaultItems.size} saved · Blind autofill enabled"
                    } else {
                        "${state.vaultItems.size} saved · Autofill paused"
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = s.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            StitchCircleIconButton(
                icon = Icons.Default.Add,
                contentDescription = "Add vault item",
                primary = true,
                onClick = {
                    vm.clearRevealedVaultItem()
                    editingMeta = null
                    showEditor = true
                },
            )
        }

        HorizontalDivider(color = s.outlineVariant)

        PullToRefreshBox(
            isRefreshing = state.vaultLoading,
            onRefresh = { vm.refreshVault() },
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item(key = "policy_card") {
                    StitchCard(modifier = Modifier.fillMaxWidth()) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(Icons.Default.Shield, contentDescription = null, tint = s.primary, modifier = Modifier.size(18.dp))
                                Text("Blind Agent Autofill", style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                            }
                            Text(
                                text = "Passwords and cards are encrypted on your server. Agents see labels only and paste directly into websites without reading secrets.",
                                style = MaterialTheme.typography.bodySmall,
                                color = s.onSurfaceVariant,
                            )
                            VaultToggleRow(
                                title = "Allow agent blind-fill",
                                checked = state.vaultPolicy.agentAccessEnabled,
                                onToggle = { vm.updateVaultPolicy(agentAccessEnabled = it) },
                            )
                            HorizontalDivider(color = s.outlineVariant)
                            VaultToggleRow(
                                title = "Require HTTPS for secrets",
                                checked = state.vaultPolicy.blockInsecureHttp,
                                onToggle = { vm.updateVaultPolicy(blockInsecureHttp = it) },
                            )
                            HorizontalDivider(color = s.outlineVariant)
                            VaultToggleRow(
                                title = "Restrict to saved websites",
                                checked = state.vaultPolicy.enforceSiteMatch,
                                onToggle = { vm.updateVaultPolicy(enforceSiteMatch = it) },
                            )
                        }
                    }
                }

                item(key = "filter_bar") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        StitchInputField(
                            value = searchQuery,
                            onValueChange = { searchQuery = it },
                            label = "Search vault",
                            placeholder = "Search label, email, or site…",
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            listOf(
                                "all" to "All (${state.vaultItems.size})",
                                "login" to "Logins",
                                "card" to "Cards",
                                "identity" to "Identity",
                                "note" to "Notes",
                            ).forEach { (key, title) ->
                                val selected = categoryFilter == key
                                Box(
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(if (selected) s.primary else s.surfaceContainerLow)
                                        .border(1.dp, if (selected) s.primary else s.outlineVariant, CircleShape)
                                        .clickable { categoryFilter = key }
                                        .padding(horizontal = 12.dp, vertical = 6.dp),
                                ) {
                                    Text(
                                        text = title,
                                        style = MaterialTheme.typography.labelMedium,
                                        color = if (selected) s.onPrimary else s.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                }

                if (filteredItems.isEmpty()) {
                    item(key = "empty_vault") {
                        StitchCard(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(18.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    text = if (state.vaultItems.isEmpty()) "No vault items yet" else "No matching vault items",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = s.onSurface,
                                )
                                Text(
                                    text = if (state.vaultItems.isEmpty()) {
                                        "Save logins, credit cards, or personal details so your agent can paste them on any site when you ask."
                                    } else {
                                        "Clear your search or switch category filters."
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = s.onSurfaceVariant,
                                )
                                if (state.vaultItems.isEmpty()) {
                                    StitchPrimaryButton(
                                        text = "Add first item",
                                        icon = Icons.Default.Add,
                                        onClick = {
                                            vm.clearRevealedVaultItem()
                                            editingMeta = null
                                            showEditor = true
                                        },
                                    )
                                }
                            }
                        }
                    }
                } else {
                    items(filteredItems, key = { it.id }) { item ->
                        StitchCard(
                            modifier = Modifier.fillMaxWidth(),
                            onClick = {
                                vm.clearRevealedVaultItem()
                                editingMeta = item
                                showEditor = true
                            },
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(40.dp)
                                        .clip(CircleShape)
                                        .background(s.primary.copy(alpha = 0.12f)),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        imageVector = vaultCategoryIcon(item.category),
                                        contentDescription = null,
                                        tint = s.primary,
                                        modifier = Modifier.size(20.dp),
                                    )
                                }
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Text(
                                            text = item.label,
                                            style = MaterialTheme.typography.titleSmall,
                                            color = s.onSurface,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f, fill = false),
                                        )
                                        StitchBadge(text = vaultCategoryLabel(item.category), tone = BadgeTone.NEUTRAL)
                                    }
                                    Text(
                                        text = item.summary.ifBlank { vaultCategoryLabel(item.category) },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = s.onSurfaceVariant,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                IconButton(onClick = { deletingMeta = item }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = s.error)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showEditor) {
        VaultEditorDialog(
            editingMeta = editingMeta,
            revealedItem = state.vaultRevealedItem?.takeIf { it.id == editingMeta?.id },
            onReveal = { id -> vm.revealVaultItem(id) },
            onDismiss = {
                vm.clearRevealedVaultItem()
                showEditor = false
            },
            onSave = { id, cat, label, sites, fields ->
                vm.saveVaultItem(id, cat, label, sites, fields)
                showEditor = false
            },
        )
    }

    deletingMeta?.let { target ->
        AlertDialog(
            onDismissRequest = { deletingMeta = null },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Delete vault item?", color = s.onSurface) },
            text = {
                Text(
                    text = "Remove \"${target.label}\" permanently from your Personal Vault?",
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        vm.deleteVaultItem(target.id)
                        deletingMeta = null
                    },
                ) { Text("Delete", color = s.error) }
            },
            dismissButton = {
                TextButton(onClick = { deletingMeta = null }) { Text("Cancel", color = s.onSurfaceVariant) }
            },
        )
    }
}

@Composable
private fun VaultToggleRow(
    title: String,
    checked: Boolean,
    onToggle: (Boolean) -> Unit,
) {
    val s = LocalStitchPalette.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.labelLarge,
            color = s.onSurface,
            modifier = Modifier.weight(1f),
        )
        Switch(checked = checked, onCheckedChange = onToggle)
    }
}

@Composable
private fun VaultEditorDialog(
    editingMeta: PersonalVaultItemMeta?,
    revealedItem: PersonalVaultItemDetail?,
    onReveal: (String) -> Unit,
    onDismiss: () -> Unit,
    onSave: (id: String?, category: String, label: String, sites: List<String>, fields: PersonalVaultFields) -> Unit,
) {
    val s = LocalStitchPalette.current
    val previewMap = remember(editingMeta) {
        editingMeta?.fields?.associate { it.field to (it.preview ?: "") } ?: emptyMap()
    }
    var category by remember(editingMeta) { mutableStateOf(editingMeta?.category ?: "login") }
    var label by remember(editingMeta) { mutableStateOf(editingMeta?.label ?: "") }
    var sitesText by remember(editingMeta) { mutableStateOf(editingMeta?.sites?.joinToString(", ") ?: "") }
    var showSecrets by remember { mutableStateOf(false) }

    var username by remember(editingMeta) { mutableStateOf(previewMap["username"] ?: "") }
    var email by remember(editingMeta) { mutableStateOf(previewMap["email"] ?: "") }
    var password by remember(editingMeta) { mutableStateOf("") }

    var cardholderName by remember(editingMeta) { mutableStateOf(previewMap["cardholderName"] ?: "") }
    var cardNumber by remember(editingMeta) { mutableStateOf("") }
    var expMonth by remember(editingMeta) { mutableStateOf(previewMap["expMonth"] ?: "") }
    var expYear by remember(editingMeta) { mutableStateOf(previewMap["expYear"] ?: "") }
    var cvv by remember(editingMeta) { mutableStateOf("") }
    var billingZip by remember(editingMeta) { mutableStateOf(previewMap["billingZip"] ?: "") }

    var fullName by remember(editingMeta) { mutableStateOf(previewMap["fullName"] ?: "") }
    var phone by remember(editingMeta) { mutableStateOf(previewMap["phone"] ?: "") }
    var addressLine1 by remember(editingMeta) { mutableStateOf(previewMap["addressLine1"] ?: "") }
    var city by remember(editingMeta) { mutableStateOf(previewMap["city"] ?: "") }
    var stateRegion by remember(editingMeta) { mutableStateOf(previewMap["state"] ?: "") }
    var postalCode by remember(editingMeta) { mutableStateOf(previewMap["postalCode"] ?: "") }
    var country by remember(editingMeta) { mutableStateOf(previewMap["country"] ?: "") }
    var notes by remember(editingMeta) {
        mutableStateOf(if (editingMeta?.category == "note") "" else (previewMap["notes"] ?: ""))
    }

    LaunchedEffect(revealedItem) {
        if (revealedItem != null) {
            val f = revealedItem.fields
            username = f.username ?: ""
            email = f.email ?: ""
            password = f.password ?: ""
            cardholderName = f.cardholderName ?: ""
            cardNumber = f.cardNumber ?: ""
            expMonth = f.expMonth ?: ""
            expYear = f.expYear ?: ""
            cvv = f.cvv ?: ""
            billingZip = f.billingZip ?: ""
            fullName = f.fullName ?: ""
            phone = f.phone ?: ""
            addressLine1 = f.addressLine1 ?: ""
            city = f.city ?: ""
            stateRegion = f.state ?: ""
            postalCode = f.postalCode ?: ""
            country = f.country ?: ""
            notes = f.notes ?: ""
            showSecrets = true
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = {
            Text(
                text = if (editingMeta != null) "Edit ${editingMeta.label}" else "Add to Personal Vault",
                color = s.onSurface,
            )
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (editingMeta == null) {
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        listOf("login", "card", "identity", "note").forEach { cat ->
                            val sel = category == cat
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(if (sel) s.primary else s.surfaceContainerLow)
                                    .clickable { category = cat }
                                    .padding(horizontal = 10.dp, vertical = 5.dp),
                            ) {
                                Text(
                                    text = vaultCategoryLabel(cat),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (sel) s.onPrimary else s.onSurface,
                                )
                            }
                        }
                    }
                } else if (revealedItem == null) {
                    StitchSecondaryButton(
                        text = "Reveal saved values",
                        icon = Icons.Default.Visibility,
                        outlined = true,
                        onClick = { onReveal(editingMeta.id) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                StitchInputField(
                    value = label,
                    onValueChange = { label = it },
                    label = "Label",
                    placeholder = when (category) {
                        "card" -> "Personal Visa"
                        "identity" -> "Home Shipping Address"
                        "note" -> "Recovery Codes"
                        else -> "GitHub Account"
                    },
                )
                StitchInputField(
                    value = sitesText,
                    onValueChange = { sitesText = it },
                    label = "Websites (optional, comma-separated)",
                    placeholder = "Leave empty for any site",
                    mono = true,
                )

                val secretTransform = if (showSecrets) VisualTransformation.None else PasswordVisualTransformation()

                when (category) {
                    "login" -> {
                        StitchInputField(value = username, onValueChange = { username = it }, label = "Username", placeholder = "alice")
                        StitchInputField(
                            value = email,
                            onValueChange = { email = it },
                            label = "Email",
                            placeholder = "alice@example.com",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                        )
                        StitchInputField(
                            value = password,
                            onValueChange = { password = it },
                            label = "Password",
                            placeholder = if (editingMeta != null && revealedItem == null) "Leave blank to keep saved" else "••••••••",
                            visualTransformation = secretTransform,
                            trailingIcon = {
                                IconButton(onClick = { showSecrets = !showSecrets }) {
                                    Icon(
                                        imageVector = if (showSecrets) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                        contentDescription = "Toggle password visibility",
                                        tint = s.onSurfaceVariant,
                                    )
                                }
                            },
                        )
                    }
                    "card" -> {
                        StitchInputField(value = cardholderName, onValueChange = { cardholderName = it }, label = "Cardholder name", placeholder = "Alex Rivera")
                        StitchInputField(
                            value = cardNumber,
                            onValueChange = { cardNumber = it },
                            label = "Card number",
                            placeholder = if (editingMeta?.cardLast4 != null && revealedItem == null) "Saved •••• ${editingMeta.cardLast4}" else "4111 1111 1111 1111",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            visualTransformation = secretTransform,
                            trailingIcon = {
                                IconButton(onClick = { showSecrets = !showSecrets }) {
                                    Icon(
                                        imageVector = if (showSecrets) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                        contentDescription = "Toggle card visibility",
                                        tint = s.onSurfaceVariant,
                                    )
                                }
                            },
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StitchInputField(
                                value = expMonth,
                                onValueChange = { expMonth = it },
                                label = "MM",
                                placeholder = "08",
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f),
                            )
                            StitchInputField(
                                value = expYear,
                                onValueChange = { expYear = it },
                                label = "YYYY",
                                placeholder = "2028",
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f),
                            )
                            StitchInputField(
                                value = cvv,
                                onValueChange = { cvv = it },
                                label = "CVV",
                                placeholder = if (editingMeta != null && revealedItem == null) "•••" else "123",
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                visualTransformation = secretTransform,
                                modifier = Modifier.weight(1f),
                            )
                        }
                        StitchInputField(value = billingZip, onValueChange = { billingZip = it }, label = "Billing ZIP (optional)", placeholder = "94105")
                    }
                    "identity" -> {
                        StitchInputField(value = fullName, onValueChange = { fullName = it }, label = "Full name", placeholder = "Alex Rivera")
                        StitchInputField(
                            value = email,
                            onValueChange = { email = it },
                            label = "Email",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                        )
                        StitchInputField(
                            value = phone,
                            onValueChange = { phone = it },
                            label = "Phone",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                        )
                        StitchInputField(value = addressLine1, onValueChange = { addressLine1 = it }, label = "Street address")
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StitchInputField(value = city, onValueChange = { city = it }, label = "City", modifier = Modifier.weight(1f))
                            StitchInputField(value = stateRegion, onValueChange = { stateRegion = it }, label = "State", modifier = Modifier.weight(1f))
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StitchInputField(value = postalCode, onValueChange = { postalCode = it }, label = "Postal code", modifier = Modifier.weight(1f))
                            StitchInputField(value = country, onValueChange = { country = it }, label = "Country", modifier = Modifier.weight(1f))
                        }
                    }
                }

                StitchInputField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = if (category == "note") "Encrypted note" else "Notes (optional)",
                    singleLine = false,
                    minLines = 2,
                    maxLines = 4,
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = label.isNotBlank(),
                onClick = {
                    val sites = sitesText.split(",").map { it.trim() }.filter { it.isNotEmpty() }
                    val fields = when (category) {
                        "login" -> PersonalVaultFields(
                            username = username.trim().ifBlank { null },
                            email = email.trim().ifBlank { null },
                            password = password.ifBlank { null },
                            notes = notes.trim().ifBlank { null },
                        )
                        "card" -> PersonalVaultFields(
                            cardholderName = cardholderName.trim().ifBlank { null },
                            cardNumber = cardNumber.trim().ifBlank { null },
                            expMonth = expMonth.trim().ifBlank { null },
                            expYear = expYear.trim().ifBlank { null },
                            cvv = cvv.trim().ifBlank { null },
                            billingZip = billingZip.trim().ifBlank { null },
                            notes = notes.trim().ifBlank { null },
                        )
                        "identity" -> PersonalVaultFields(
                            fullName = fullName.trim().ifBlank { null },
                            email = email.trim().ifBlank { null },
                            phone = phone.trim().ifBlank { null },
                            addressLine1 = addressLine1.trim().ifBlank { null },
                            city = city.trim().ifBlank { null },
                            state = stateRegion.trim().ifBlank { null },
                            postalCode = postalCode.trim().ifBlank { null },
                            country = country.trim().ifBlank { null },
                            notes = notes.trim().ifBlank { null },
                        )
                        else -> PersonalVaultFields(notes = notes.trim().ifBlank { null })
                    }
                    onSave(editingMeta?.id, category, label.trim(), sites, fields)
                },
            ) { Text("Save", color = s.primary) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel", color = s.onSurfaceVariant) }
        },
    )
}

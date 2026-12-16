// ================= CONFIGURACIÓN DE SUPABASE Y USUARIOS =================
const SUPABASE_URL = "https://nahwuotzqxfhxbkoufvo.supabase.co";
const SUPABASE_KEY = "sb_publishable_r6L1GXkQvb8eRgxaN_OzSA_15zrOnaa";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const USUARIOS = {
    admin: { password: "1234", rol: "admin", nombre: "Administrador" },
    empleado: { password: "1234", rol: "empleado", nombre: "Empleado 1" }
};

const PRODUCTOS = [
    { key: "camisolas", nombre: "Camisolas" },
    { key: "pantalones", nombre: "Pantalones" },
    { key: "camisas", nombre: "Camisas" }
];

let usuarioActual = null;

// ================= UTILIDADES DE FECHA Y VALIDACIÓN =================
function getFechaHoy() {
    const hoy = new Date();
    const anio = hoy.getFullYear();
    const mes = String(hoy.getMonth() + 1).padStart(2, "0");
    const dia = String(hoy.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
}

function getHoraActual() {
    return new Date().toLocaleTimeString("es-BO", { hour12: false });
}

function leerEntero(id) {
    const val = parseInt(document.getElementById(id).value, 10);
    return isNaN(val) || val < 0 ? 0 : val;
}

// ================= INICIO Y CIERRE DE SESIÓN =================
document.getElementById("formLogin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const userInput = document.getElementById("usuario").value.trim().toLowerCase();
    const passInput = document.getElementById("password").value;
    const errorEl = document.getElementById("errorLogin");

    if (USUARIOS[userInput] && USUARIOS[userInput].password === passInput) {
        usuarioActual = { username: userInput, ...USUARIOS[userInput] };
        errorEl.textContent = "";
        await mostrarAplicacion();
    } else {
        errorEl.textContent = "Usuario o contraseña incorrectos.";
    }
});

document.getElementById("btnCerrarSesion").addEventListener("click", () => {
    usuarioActual = null;
    document.getElementById("formLogin").reset();
    document.getElementById("appSection").classList.add("oculto");
    document.getElementById("loginSection").classList.remove("oculto");
});

async function mostrarAplicacion() {
    document.getElementById("loginSection").classList.add("oculto");
    document.getElementById("appSection").classList.remove("oculto");
    document.getElementById("fechaActual").textContent = `Fecha: ${getFechaHoy()}`;
    document.getElementById("infoUsuario").textContent = `${usuarioActual.nombre} (${usuarioActual.rol})`;

    const adminSec = document.getElementById("adminSection");
    const empSec = document.getElementById("empleadoSection");

    if (usuarioActual.rol === "admin") {
        document.getElementById("tituloPanel").textContent = "Panel de Administrador";
        adminSec.classList.remove("oculto");
        empSec.classList.add("oculto");
        await renderizarPanelAdmin();
    } else {
        document.getElementById("tituloPanel").textContent = "Panel de Empleado";
        empSec.classList.remove("oculto");
        adminSec.classList.add("oculto");
        await renderizarPanelEmpleado();
    }
}

// ================= LÓGICA DEL ADMINISTRADOR =================
document.getElementById("formAdmin").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!usuarioActual || usuarioActual.rol !== "admin") return;

    const productosRegistrados = {};
    let totalIngresado = 0;

    PRODUCTOS.forEach(({ key }) => {
        const fila = {
            llegaron: leerEntero(`admin-${key}-llegaron`),
            listas: leerEntero(`admin-${key}-listas`),
            defectuosas: leerEntero(`admin-${key}-defectuosas`),
            sucias: leerEntero(`admin-${key}-sucias`),
            faltan: leerEntero(`admin-${key}-faltan`)
        };
        totalIngresado += fila.llegaron + fila.listas + fila.defectuosas + fila.sucias + fila.faltan;
        productosRegistrados[key] = fila;
    });

    if (totalIngresado === 0) {
        alert("Ingresa al menos una cantidad mayor a 0 antes de guardar.");
        return;
    }

    const btnSubmit = e.target.querySelector('button[type="submit"]');
    btnSubmit.disabled = true;

    const { error } = await db
        .from("admin_registros")
        .insert([{
            fecha: getFechaHoy(),
            hora: getHoraActual(),
            productos: productosRegistrados
        }]);

    btnSubmit.disabled = false;

    if (error) {
        alert("Error al guardar en Supabase: " + error.message);
        return;
    }

    document.getElementById("formAdmin").reset();
    document.getElementById("msgAdmin").textContent = "Registro guardado en la nube correctamente.";
    setTimeout(() => { document.getElementById("msgAdmin").textContent = ""; }, 3000);

    await renderizarPanelAdmin();
});

async function renderizarPanelAdmin() {
    const tbodyTotales = document.getElementById("tablaTotalesAdmin");
    const tbodyAsistencia = document.getElementById("tablaAsistenciaAdmin");
    const tbodyReportes = document.getElementById("tablaReportesEmpleadosAdmin");

    tbodyTotales.innerHTML = `<tr><td colspan="6">Cargando datos...</td></tr>`;
    tbodyAsistencia.innerHTML = `<tr><td colspan="5">Cargando datos...</td></tr>`;
    tbodyReportes.innerHTML = `<tr><td colspan="7">Cargando datos...</td></tr>`;

    const [resAdmin, resAsistencias, resReportes] = await Promise.all([
        db.from("admin_registros").select("*"),
        db.from("empleado_asistencias").select("*").order("created_at", { ascending: false }),
        db.from("empleado_reportes").select("*").order("created_at", { ascending: false })
    ]);

    if (resAdmin.error || resAsistencias.error || resReportes.error) {
        const msg = (resAdmin.error || resAsistencias.error || resReportes.error).message;
        alert("Error al cargar datos de Supabase: " + msg);
        return;
    }

    // 1. Totales acumulados exclusivos del Admin
    const totales = {
        camisolas: { llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0 },
        pantalones: { llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0 },
        camisas: { llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0 }
    };

    resAdmin.data.forEach((reg) => {
        PRODUCTOS.forEach(({ key }) => {
            const p = reg.productos?.[key];
            if (!p) return;
            totales[key].llegaron += Number(p.llegaron) || 0;
            totales[key].listas += Number(p.listas) || 0;
            totales[key].defectuosas += Number(p.defectuosas) || 0;
            totales[key].sucias += Number(p.sucias) || 0;
            totales[key].faltan += Number(p.faltan) || 0;
        });
    });

    tbodyTotales.innerHTML = PRODUCTOS.map(({ key, nombre }) => `
        <tr>
            <td><strong>${nombre}</strong></td>
            <td>${totales[key].llegaron}</td>
            <td>${totales[key].listas}</td>
            <td>${totales[key].defectuosas}</td>
            <td>${totales[key].sucias}</td>
            <td>${totales[key].faltan}</td>
        </tr>
    `).join("");

    // 2. Asistencias de empleados
    const asistencias = resAsistencias.data;
    if (asistencias.length === 0) {
        tbodyAsistencia.innerHTML = `<tr><td colspan="5">Aún no hay asistencias registradas.</td></tr>`;
    } else {
        tbodyAsistencia.innerHTML = asistencias.map((a) => `
            <tr>
                <td>${a.fecha}</td>
                <td>${a.nombre}</td>
                <td>${a.entrada || "-"}</td>
                <td>${a.reporte_completado ? "Completado" : "Pendiente"}</td>
                <td>${a.salida || "En turno"}</td>
            </tr>
        `).join("");
    }

    // 3. Reportes independientes de empleados
    const reportes = resReportes.data;
    if (reportes.length === 0) {
        tbodyReportes.innerHTML = `<tr><td colspan="7">Aún no hay reportes enviados por empleados.</td></tr>`;
    } else {
        let filas = "";
        reportes.forEach((rep) => {
            PRODUCTOS.forEach(({ key, nombre }) => {
                const p = rep.productos?.[key];
                if (!p) return;
                filas += `
                    <tr>
                        <td>${rep.fecha} ${rep.hora}</td>
                        <td>${rep.nombre}</td>
                        <td><strong>${nombre}</strong></td>
                        <td>${p.listas}</td>
                        <td>${p.defectuosas}</td>
                        <td>${p.sucias}</td>
                        <td>${p.faltan}</td>
                    </tr>
                `;
            });
        });
        tbodyReportes.innerHTML = filas;
    }
}

// ================= LÓGICA DEL EMPLEADO =================
async function obtenerAsistenciaHoy() {
    const { data, error } = await db
        .from("empleado_asistencias")
        .select("*")
        .eq("fecha", getFechaHoy())
        .eq("usuario", usuarioActual.username)
        .maybeSingle();

    if (error) {
        alert("Error al consultar asistencia: " + error.message);
        return null;
    }
    return data;
}

async function renderizarPanelEmpleado() {
    const btnEntrada = document.getElementById("btnEntrada");
    const btnSalida = document.getElementById("btnSalida");
    const estadoBox = document.getElementById("estadoJornada");
    const btnGuardarReporte = document.getElementById("btnGuardarReporteEmp");
    const inputsEmp = document.querySelectorAll("#formEmpleado input");
    const tbody = document.getElementById("tablaMiHistorialEmp");

    estadoBox.textContent = "Consultando estado de tu jornada...";
    tbody.innerHTML = `<tr><td colspan="6">Cargando reportes...</td></tr>`;

    const [asistencia, resReportes] = await Promise.all([
        obtenerAsistenciaHoy(),
        db.from("empleado_reportes")
            .select("*")
            .eq("usuario", usuarioActual.username)
            .order("created_at", { ascending: false })
    ]);

    if (!asistencia) {
        estadoBox.textContent = "Aún no has marcado tu entrada hoy. Haz clic en 'Marcar Entrada' para iniciar tu jornada.";
        btnEntrada.disabled = false;
        btnSalida.disabled = true;
        btnGuardarReporte.disabled = true;
        inputsEmp.forEach((inp) => inp.disabled = true);
    } else if (asistencia.entrada && !asistencia.reporte_completado) {
        estadoBox.textContent = `Entrada marcada a las ${asistencia.entrada}. Antes de marcar tu salida, registra el estado de las prendas.`;
        btnEntrada.disabled = true;
        btnSalida.disabled = true;
        btnGuardarReporte.disabled = false;
        inputsEmp.forEach((inp) => inp.disabled = false);
    } else if (asistencia.entrada && asistencia.reporte_completado && !asistencia.salida) {
        estadoBox.textContent = `Entrada: ${asistencia.entrada} | Reporte diario guardado. Ya puedes marcar tu salida.`;
        btnEntrada.disabled = true;
        btnSalida.disabled = false;
        btnGuardarReporte.disabled = true;
        inputsEmp.forEach((inp) => inp.disabled = true);
    } else {
        estadoBox.textContent = `Jornada finalizada hoy. Entrada: ${asistencia.entrada} | Salida: ${asistencia.salida}.`;
        btnEntrada.disabled = true;
        btnSalida.disabled = true;
        btnGuardarReporte.disabled = true;
        inputsEmp.forEach((inp) => inp.disabled = true);
    }

    if (resReportes.error) {
        tbody.innerHTML = `<tr><td colspan="6">Error al cargar historial: ${resReportes.error.message}</td></tr>`;
        return;
    }

    const misReportes = resReportes.data;
    if (misReportes.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6">Todavía no has enviado ningún reporte.</td></tr>`;
    } else {
        let filas = "";
        misReportes.forEach((rep) => {
            PRODUCTOS.forEach(({ key, nombre }) => {
                const p = rep.productos?.[key];
                if (!p) return;
                filas += `
                    <tr>
                        <td>${rep.fecha} ${rep.hora}</td>
                        <td><strong>${nombre}</strong></td>
                        <td>${p.listas}</td>
                        <td>${p.defectuosas}</td>
                        <td>${p.sucias}</td>
                        <td>${p.faltan}</td>
                    </tr>
                `;
            });
        });
        tbody.innerHTML = filas;
    }
}

// Marcar Entrada (solo 1 vez por día, reforzado por restricción UNIQUE en Supabase)
document.getElementById("btnEntrada").addEventListener("click", async () => {
    const btnEntrada = document.getElementById("btnEntrada");
    btnEntrada.disabled = true;

    const { error } = await db
        .from("empleado_asistencias")
        .insert([{
            fecha: getFechaHoy(),
            usuario: usuarioActual.username,
            nombre: usuarioActual.nombre,
            entrada: getHoraActual(),
            reporte_completado: false,
            salida: null
        }]);

    if (error) {
        if (error.code === "23505") {
            alert("Ya marcaste tu entrada el día de hoy.");
        } else {
            alert("Error al marcar entrada: " + error.message);
        }
    }

    await renderizarPanelEmpleado();
});

// Guardar reporte diario del empleado (desbloquea el botón de salida)
document.getElementById("formEmpleado").addEventListener("submit", async (e) => {
    e.preventDefault();
    const asistencia = await obtenerAsistenciaHoy();

    if (!asistencia || !asistencia.entrada) {
        alert("Primero debes marcar tu entrada.");
        return;
    }
    if (asistencia.reporte_completado) {
        alert("Ya registraste tu reporte de prendas hoy.");
        return;
    }

    const btnGuardar = document.getElementById("btnGuardarReporteEmp");
    btnGuardar.disabled = true;

    const productosReporte = {};
    PRODUCTOS.forEach(({ key }) => {
        productosReporte[key] = {
            listas: leerEntero(`emp-${key}-listas`),
            defectuosas: leerEntero(`emp-${key}-defectuosas`),
            sucias: leerEntero(`emp-${key}-sucias`),
            faltan: leerEntero(`emp-${key}-faltan`)
        };
    });

    const { error: errReporte } = await db
        .from("empleado_reportes")
        .insert([{
            fecha: getFechaHoy(),
            hora: getHoraActual(),
            usuario: usuarioActual.username,
            nombre: usuarioActual.nombre,
            productos: productosReporte
        }]);

    if (errReporte) {
        btnGuardar.disabled = false;
        alert("Error al guardar tu reporte: " + errReporte.message);
        return;
    }

    const { error: errAsist } = await db
        .from("empleado_asistencias")
        .update({ reporte_completado: true })
        .eq("id", asistencia.id);

    if (errAsist) {
        alert("El reporte se guardó, pero hubo un error al actualizar tu asistencia: " + errAsist.message);
    }

    document.getElementById("formEmpleado").reset();
    document.getElementById("msgEmpleado").textContent = "Reporte guardado en la nube. Ahora puedes marcar tu salida.";
    setTimeout(() => { document.getElementById("msgEmpleado").textContent = ""; }, 4000);

    await renderizarPanelEmpleado();
});

// Marcar Salida (solo después de entrada + reporte)
document.getElementById("btnSalida").addEventListener("click", async () => {
    const asistencia = await obtenerAsistenciaHoy();

    if (!asistencia || !asistencia.entrada) {
        alert("Primero debes marcar tu entrada.");
        return;
    }
    if (!asistencia.reporte_completado) {
        alert("Debes registrar las prendas listas, defectuosas, sucias y faltantes antes de marcar tu salida.");
        return;
    }
    if (asistencia.salida) {
        alert("Ya marcaste tu salida hoy.");
        return;
    }

    const btnSalida = document.getElementById("btnSalida");
    btnSalida.disabled = true;

    const { error } = await db
        .from("empleado_asistencias")
        .update({ salida: getHoraActual() })
        .eq("id", asistencia.id);

    if (error) {
        btnSalida.disabled = false;
        alert("Error al marcar salida: " + error.message);
        return;
    }

    await renderizarPanelEmpleado();
});
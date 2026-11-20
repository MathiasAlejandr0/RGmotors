# -*- coding: utf-8 -*-
"""
Rellena el modelo del profesor conservando logo Duoc, estilos y estructura.
Salida: Informe de práctica — primer avance — RG Motors.
"""
from __future__ import annotations

import shutil
from copy import deepcopy
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn
from docx.text.paragraph import Paragraph

SRC = Path(r"C:\Users\mathi\OneDrive\Escritorio\[Modelo] Informe P. Profesional.docx")
OUT = Path(
    r"C:\Users\mathi\OneDrive\Escritorio\Informe-Practica-Avance1-RGMotors-Mathias-Jara.docx"
)
OUT2 = Path(
    r"C:\Users\mathi\OneDrive\Escritorio\rgmotors\documentos\Informe-Practica-Avance1-RGMotors-Mathias-Jara.docx"
)


def set_run_text(paragraph: Paragraph, text: str) -> None:
    """Reemplaza el texto del párrafo manteniendo el primer run si existe."""
    if paragraph.runs:
        paragraph.runs[0].text = text
        for r in paragraph.runs[1:]:
            r.text = ""
    else:
        paragraph.add_run(text)


def insert_paragraph_after(paragraph: Paragraph, text: str, style: str | None = None) -> Paragraph:
    """Inserta un párrafo nuevo justo después de `paragraph`."""
    new_p = deepcopy(paragraph._p)
    # limpiar contenido del clon
    for child in list(new_p):
        if child.tag in (
            qn("w:r"),
            qn("w:hyperlink"),
            qn("w:bookmarkStart"),
            qn("w:bookmarkEnd"),
        ):
            # keep pPr only
            pass
    # Mejor: crear p vacío con mismo pPr
    pPr = new_p.find(qn("w:pPr"))
    fresh = paragraph._p.makeelement(qn("w:p"), {})
    if pPr is not None:
        fresh.append(deepcopy(pPr))
    paragraph._p.addnext(fresh)
    new_para = Paragraph(fresh, paragraph._parent)
    if style:
        try:
            new_para.style = style
        except Exception:
            pass
    new_para.add_run(text)
    return new_para


def fill_after_heading(doc: Document, heading_text_prefix: str, paragraphs: list[str]) -> None:
    """Busca el heading cuyo texto empieza con prefix y rellena el Normal vacío siguiente."""
    target_idx = None
    for i, p in enumerate(doc.paragraphs):
        style = (p.style.name or "") if p.style else ""
        if not style.startswith("Heading"):
            continue
        if p.text.strip().startswith(heading_text_prefix):
            target_idx = i
            break
    if target_idx is None:
        raise RuntimeError(f"No se encontró heading: {heading_text_prefix}")

    # El siguiente párrafo vacío (Normal) es el ancla
    anchor = None
    for j in range(target_idx + 1, len(doc.paragraphs)):
        pj = doc.paragraphs[j]
        if pj.style.name.startswith("Heading"):
            break
        if not pj.text.strip():
            anchor = pj
            break
        # si ya tiene texto, igual usamos ese como primer bloque a reemplazar
        anchor = pj
        break

    if anchor is None:
        # insertar después del heading
        anchor = insert_paragraph_after(doc.paragraphs[target_idx], "", "Normal")

    if not paragraphs:
        return

    set_run_text(anchor, paragraphs[0])
    last = anchor
    for text in paragraphs[1:]:
        last = insert_paragraph_after(last, text, "Normal")


def main() -> None:
    shutil.copy2(SRC, OUT)

    doc = Document(str(OUT))

    # --- Portada (tabla) ---
    table = doc.tables[0]
    cover = {
        0: "RG Motors Chile",
        1: "Puerto Montt",
        2: "(completar con el nombre del docente tutor)",
        3: "Mathias Alejandro Jara Alvarado",
        4: "(completar fecha de inicio)",
        5: "(completar fecha de término)",
    }
    for row_idx, value in cover.items():
        # tercera columna es el valor
        cell = table.rows[row_idx].cells[2]
        # limpiar y escribir
        cell.text = value
        for p in cell.paragraphs:
            for r in p.runs:
                r.font.name = "Calibri"

    antecedentes = [
        "El estudiante Mathias Alejandro Jara Alvarado cursa la carrera de Ingeniería en Informática en el Instituto Profesional Duoc UC, Sede Puerto Montt, Escuela de Informática y Telecomunicaciones. La presente práctica profesional se desarrolla en el centro de práctica RG Motors Chile, automotora de vehículos usados ubicada en Puerto Montt, y tiene como foco el trabajo en el área de informática de la empresa, orientado a resolver necesidades tecnológicas reales vinculadas a la presencia web y a la mejora de los canales digitales de venta.",
        "De acuerdo con el perfil de egreso oficial de la carrera, el Ingeniero o la Ingeniera en Informática de Duoc UC diseña, desarrolla, implementa y despliega soluciones informáticas, resolviendo problemas complejos en su área de especialización profesional. En este contexto, evalúa y aplica estándares, marcos de trabajo y regulatorios, tecnologías y metodologías. Cuenta con una cultura de innovación y trabaja colaborativamente para evaluar y gestionar proyectos informáticos interdisciplinarios, integrando la capacidad analítica y el pensamiento crítico, lo que le permite comprender y resolver las necesidades de las organizaciones. Integra en su quehacer la ética profesional y el aprendizaje permanente, y se comunica a través de distintos medios en diversos contextos (Duoc UC, s. f.).",
        "En la Sede Puerto Montt, la especialización disponible para la carrera incluye Desarrollo de Software. El campo laboral de dicha especialización considera organizaciones de distinto tipo donde exista transformación digital, pudiendo el profesional desempeñarse en ingeniería de requisitos, calidad de software, bases de datos, desarrollo front-end, back-end, full stack o roles de gestión de proyectos (Duoc UC, s. f.). La práctica en RG Motors se vincula especialmente con el desarrollo full stack, la integración de sistemas, la operación de una plataforma en producción y la solución de problemas informáticos del negocio.",
        "Respecto de las motivaciones personales que llevaron al estudiante a optar por esta carrera, se destaca que la informática ha sido un interés presente desde la infancia. Desde niño se acercó a la tecnología por gusto propio, explorando computadores, software y resolución de problemas técnicos. Esa afinidad temprana explica la decisión de estudiar formalmente Ingeniería en Informática en Duoc UC Puerto Montt: no se trata de una elección circunstancial, sino de continuar formándose en lo que más le ha interesado a lo largo de su vida. Hoy, cercano al cierre de la carrera, la práctica profesional representa la oportunidad de aplicar esa vocación en un entorno laboral real.",
        "Las expectativas respecto de la práctica son claras y acotadas al contexto de RG Motors. El estudiante espera: (1) insertarse en el área de informática de la automotora y comprender sus procesos comerciales y operativos; (2) diseñar, desarrollar e implementar soluciones que den a la empresa presencia web propia, con catálogo digital de vehículos usados; (3) contribuir a aumentar las oportunidades de venta a través de canales web (sitio oficial, formularios, simulador de crédito, contacto y seguimiento de leads); (4) fortalecer competencias del perfil de egreso en desarrollo de software, seguridad, despliegue y gestión de proyecto; y (5) reflexionar de forma continua sobre su desempeño, aprendizajes y aportes al centro de práctica, según lo exige el proceso formativo de Duoc UC.",
    ]

    centro = [
        "El centro de práctica es RG Motors Chile, automotora dedicada a la compraventa de vehículos usados (segunda mano) en la ciudad de Puerto Montt, Región de Los Lagos. La empresa cuenta con un catálogo amplio de unidades, pero al momento de iniciar la práctica no disponía de servicios web propios adecuados a su operación. Por ello, el estudiante realiza su práctica en el área de informática, con el encargo de resolver problemas tecnológicos de la organización, en particular la construcción y puesta en marcha de la plataforma web institucional y la habilitación de canales digitales que apoyen el aumento de ventas.",
        "Nombre de la empresa: RG Motors Chile. RUT: (completar con el RUT tributario de la empresa). Giro: compraventa de vehículos usados / automotora. Dirección: Av. El Tepual (Ex Banco de Chile), Puerto Montt. Teléfono / WhatsApp: +56 9 5907 3127. Correo: administracion@rgmotorschile.cl. Página web: https://www.rgmotorschile.cl.",
        "Presentación y reseña. RG Motors Chile opera como automotora de vehículos usados en Puerto Montt. Su actividad principal es comercializar automóviles de segunda mano a clientes particulares y empresas de la zona y regiones aledañas. A diferencia de depender exclusivamente de portales de terceros, la empresa identificó la necesidad de contar con un canal digital propio: un sitio web con catálogo, fichas de vehículos, simulador de financiamiento y captación de leads, administrable desde un panel interno. Esa necesidad constituye el eje de la práctica profesional del estudiante.",
        "Organización y servicios. La organización comercializa vehículos usados, ofrece atención en showroom y gestiona procesos de consulta, reserva y crédito asociado a partners financieros. El número exacto de empleados debe confirmarse con la administración del centro de práctica. El estudiante se desempeña en el área de Informática / Tecnología (desarrollo y operación de la plataforma web), con dependencia directa de la administración de RG Motors Chile.",
        "Identificación del supervisor directo en el centro de práctica (completar con datos oficiales): Nombre completo: (completar). Profesión: (completar). Cargo: (completar). Teléfono: (completar). Correo electrónico: (completar).",
        "Descripción general del rubro. RG Motors se inserta en el rubro automotor de vehículos usados en Chile, un mercado altamente digitalizado en la etapa de búsqueda y comparación previa a la visita a sucursal. Se relaciona con otras empresas del área —portales clasificados, financieras automotrices y otras automotoras regionales—, pero su diferenciación buscada a través de esta práctica es contar con presencia web propia, control del catálogo y un flujo de contacto directo con el cliente.",
    ]

    trabajo = [
        "En esta primera etapa de la práctica, el cargo desempeñado por el estudiante corresponde al de practicante de Informática / desarrollador full stack en RG Motors Chile. Las funciones y tareas iniciales se orientan a diagnosticar la brecha digital de la automotora y a implementar la solución web en producción.",
        "1. Relevar la situación informática de la empresa: ausencia de sitio web propio adecuado, dependencia de canales de terceros y necesidad de catálogo digital actualizable.",
        "2. Definir e implementar la arquitectura de la plataforma web (aplicación Next.js desplegada en Vercel, datos operativos en almacenamiento KV/Redis, medios en Blob, dominio rgmotorschile.cl).",
        "3. Desarrollar el catálogo público de vehículos usados, fichas técnicas, filtros y estados comerciales.",
        "4. Implementar panel de administración para gestión de stock, sincronización con planillas y fotografías, y operación diaria del inventario.",
        "5. Integrar captación de leads (contacto, prueba de manejo, crédito) y notificaciones por correo transaccional.",
        "6. Configurar sincronización de inventario desde Google Sheets y fotografías desde Google Drive hacia la plataforma.",
        "7. Aplicar medidas de seguridad básicas de aplicación (sesión de administración, secretos, cabeceras de seguridad y control de acceso a APIs sensibles).",
        "8. Documentar accesos, operación y criterios de continuidad para la empresa.",
        "Estas tareas se encuentran en desarrollo continuo durante la práctica. El detalle de avances posteriores, evidencias técnicas y métricas de uso se profundizará en el segundo avance y en el informe final, conforme al instructivo de Duoc UC.",
    ]

    reflexion = [
        "Para el estudiante, el inicio de la práctica en RG Motors ha sido significativo porque conecta directamente la formación de Ingeniería en Informática con un problema real de negocio: una automotora con amplio catálogo de usados que necesitaba presencia web para competir y vender mejor por canales digitales. Habiendo comprendido las partes de la tarea —diagnóstico, desarrollo, despliegue y operación—, ahora se da cuenta de que cada módulo del sitio (catálogo, administración, sincronización y leads) se relaciona con el objetivo comercial de atraer y convertir clientes.",
        "Las competencias del perfil de egreso que más se han puesto en práctica hasta el momento son el diseño e implementación de soluciones de software, la resolución de necesidades de la organización mediante tecnología y la gestión del trabajo por entregas en un entorno real. También se ha reforzado la capacidad de comunicar decisiones técnicas a la administración de la empresa y de priorizar lo que genera valor (sitio publicado, catálogo usable y contacto directo).",
        "Respecto de los aprendizajes del proceso formativo que aportan al desempeño actual, destacan las asignaturas y experiencias previas en programación, bases de datos, desarrollo web y buenas prácticas de ingeniería de software. Esos contenidos permiten enfrentar la práctica con un marco conceptual claro: ciclo de vida del software, seguridad básica, control de versiones y despliegue. Aun así, el estudiante reconoce espacios de mejora en la sistematización de evidencias semanales y en la medición formal del impacto comercial del canal web, aspectos que se profundizarán en los siguientes avances del informe.",
        "Fue especialmente relevante constatar que la eficacia del trabajo no se mide solo por código funcionando en local, sino por una plataforma estable en producción, entendible para el equipo de la automotora y alineada al rubro de vehículos usados en Puerto Montt. Esta comprensión será útil en el lugar de trabajo futuro, ya que el rol del ingeniero en informática incluye traducir necesidades del negocio en soluciones operables.",
        "Aporte al centro de práctica (primera aproximación). Problemática detectada: al inicio de la práctica se identificó que RG Motors Chile, pese a contar con un catálogo amplio de vehículos usados, no disponía de una plataforma web propia suficiente para publicar inventario, captar interesados y apoyar el proceso de venta digital. Marco conceptual: desde la ingeniería de software y el perfil de egreso de Duoc UC, el aporte se plantea como el diseño, desarrollo, implementación y despliegue de una solución informática que resuelve una necesidad organizacional concreta. Propuesta de mejora: desarrollar y operar la plataforma web de RG Motors (catálogo, ficha, administración, sincronización, formularios y notificaciones) bajo el dominio www.rgmotorschile.cl. El detalle de costos, cronograma y evidencias se ampliará en el segundo avance y en el informe final.",
    ]

    conclusion = [
        "En este primer avance se presenta el contexto formativo del estudiante, el perfil de egreso de Ingeniería en Informática de Duoc UC, las motivaciones personales asociadas a una vocación por la informática desde la infancia y las expectativas de la práctica en RG Motors Chile. Asimismo, se describe el centro de práctica como automotora de vehículos usados en Puerto Montt y se expone el trabajo inicial en el área de informática orientado a la presencia web y al fortalecimiento de los canales digitales de venta. Las próximas entregas profundizarán el trabajo realizado, el aporte al centro de práctica y la reflexión final, de acuerdo con el instructivo institucional.",
    ]

    bibliografia = [
        "Duoc UC. (s. f.). Ingeniería en Informática — perfil de egreso y campo laboral. https://www.duoc.cl/carreras/ingenieria-en-informatica/",
        "Duoc UC. (s. f.). Instructivo estudiante — Informe de Práctica Profesional.",
        "Le Boterf, G. (2008). Referenciado en el instructivo institucional de práctica profesional de Duoc UC respecto del proceso reflexivo y la competencia situada.",
        "RG Motors Chile. (2026). Sitio web institucional. https://www.rgmotorschile.cl",
    ]

    anexos = [
        "Anexo A. Capturas del sitio público https://www.rgmotorschile.cl (home y catálogo) — por adjuntar.",
        "Anexo B. Evidencia de panel de administración y sincronización de inventario — por adjuntar.",
        "Anexo C. Datos del supervisor directo del centro de práctica — por completar.",
    ]

    fill_after_heading(doc, "Antecedentes generales de la práctica", antecedentes)
    fill_after_heading(doc, "Centro de práctica", centro)
    fill_after_heading(doc, "Trabajo realizado", trabajo)
    fill_after_heading(doc, "Reflexión", reflexion)
    fill_after_heading(doc, "Conclusión", conclusion)
    fill_after_heading(doc, "Bibliografía", bibliografia)
    fill_after_heading(doc, "Anexos", anexos)

    doc.save(str(OUT))
    OUT2.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(OUT, OUT2)
    print("OK", OUT)
    print("OK", OUT2)


if __name__ == "__main__":
    main()

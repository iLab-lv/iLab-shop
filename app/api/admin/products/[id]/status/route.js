import { NextResponse } from 'next/server';
import { updateAdminProductStatus } from '../../../../../../lib/adminProducts';
import { PERMISSIONS } from '../../../../../../lib/auth/roles.mjs';
import { authorizeAdminMutation, PRIVATE_NO_STORE } from '../../../../../../lib/auth/adminMutationAuth';
import { readJsonObject } from '../../../../../../lib/adminCatalogHttp';
import { productErrorResponse } from '../../../../../../lib/adminProductHttp';

export async function PATCH(request, { params }) {
  const denied = await authorizeAdminMutation(request, PERMISSIONS.MANAGE_CATALOG);
  if (denied) return denied;
  try {
    const { id } = await params;
    const product = await updateAdminProductStatus(id, await readJsonObject(request));
    return NextResponse.json({ product }, { headers: PRIVATE_NO_STORE });
  } catch (error) {
    return productErrorResponse(error, 'Unable to update product status.');
  }
}
